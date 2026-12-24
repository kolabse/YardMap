(() => {
    const escapeXml=value=>String(value).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&apos;'}[c]));
    const number=n=>Number(n.toPrecision(12));
    function pngWithResolution(bytes,dpi=150) {
        const signature=[137,80,78,71,13,10,26,10];
        if(!(bytes instanceof Uint8Array)||!signature.every((n,i)=>bytes[i]===n)||!Number.isFinite(dpi)||dpi<1||dpi>600)throw new Error('Неверные PNG или разрешение.');
        const view=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength),chunks=[];let offset=8,ended=false;
        while(offset<bytes.length) {
            if(offset+12>bytes.length)throw new Error('Повреждён PNG.');const length=view.getUint32(offset),end=offset+length+12;
            if(end>bytes.length)throw new Error('Повреждён PNG.');
            const type=String.fromCharCode(...bytes.slice(offset+4,offset+8));
            if(!chunks.length&&type!=='IHDR')throw new Error('Отсутствует заголовок PNG.');
            if(type!=='pHYs')chunks.push(bytes.slice(offset,end));offset=end;
            if(type==='IEND'){ended=true;break;}
        }
        if(!ended||offset!==bytes.length)throw new Error('Повреждён PNG.');
        const phys=new Uint8Array(21),pv=new DataView(phys.buffer);pv.setUint32(0,9);phys.set([112,72,89,115],4);
        pv.setUint32(8,Math.round(dpi/.0254));pv.setUint32(12,Math.round(dpi/.0254));phys[16]=1;
        let crc=0xffffffff;for(const byte of phys.slice(4,17)){crc^=byte;for(let bit=0;bit<8;bit++)crc=(crc>>>1)^((crc&1)?0xedb88320:0);}
        pv.setUint32(17,(crc^0xffffffff)>>>0);chunks.splice(1,0,phys);
        const result=new Uint8Array(8+chunks.reduce((sum,c)=>sum+c.length,0));result.set(signature);offset=8;
        for(const chunk of chunks){result.set(chunk,offset);offset+=chunk.length;}return result;
    }
    function buildPrintDocument(result,url) {
        if(typeof url!=='string'||!url.startsWith('blob:')||![result.widthMm,result.heightMm].every(n=>Number.isFinite(n)&&n>0))throw new Error('Неверная печатная страница.');
        return `<!DOCTYPE html><html lang="ru"><head><title>План участка</title><style>@page{size:${result.widthMm}mm ${result.heightMm}mm;margin:0}html,body{margin:0;padding:0}img{display:block;width:${result.widthMm}mm;height:${result.heightMm}mm}</style></head><body><img alt="Печатный план" src="${escapeXml(url)}"></body></html>`;
    }
    class PlanScaleError extends Error {}
    // Work in paper millimetres so that labels stay readable at every scale.
    function placeLabels(notes,items,bounds){
        const occupied=[];
        function reserve(x,y,width){
            const box={left:x-width/2,right:x+width/2,top:y-2.2,bottom:y+2.2};
            if(box.left<bounds.left || box.right>bounds.right || box.top<bounds.top || box.bottom>bounds.bottom ||
                occupied.some(b=>box.left<b.right && box.right>b.left && box.top<b.bottom && box.bottom>b.top))return false;
            occupied.push(box);
            return true;
        }
        function nearby(x,y,width,steps){
            for(let step=1;step<=steps;step++){
                for(const [dx,dy] of [[0,step],[0,-step],[-step,0],[step,0],[-step,-step],[step,-step],[-step,step],[step,step]]){
                    const cx=x+dx*4,cy=y+dy*5;
                    if(reserve(cx,cy,width))return {x:cx,y:cy,sourceX:x,sourceY:y};
                }
            }
        }
        // Dimensions take precedence over constraint names, then object labels.
        // Reserve the same boxes for all three, including displaced markers.
        const annotations=notes.map(({x,y,value,id})=>{
            const width=2.7*[...value].length+1;
            if(reserve(x,y,width))return {x,y,label:value};
            const shifted=nearby(x,y,width,2);
            if(shifted)return {...shifted,label:value};
            const markerWidth=2.7*id.length+1;
            const position=reserve(x,y,markerWidth)?{x,y}:nearby(x,y,markerWidth,39);
            if(!position)throw new Error('Для подписей мало места. Выберите больший лист или измените ориентацию.');
            return {...position,label:id,key:id+' '+value};
        });
        const objects=items.map(({x,y,name,id},index)=>{
            const full=id+' '+name;
            const fullWidth=2.7*[...full].length+1;
            const crowded=items.some((item,i)=>i!==index && Math.abs(item.y-y)<4.4 &&
                Math.abs(item.x-x)<fullWidth/2+4);
            if(!crowded && reserve(x,y,fullWidth))return {x,y,label:full};
            const width=3+id.length*1.7;
            if(reserve(x,y,width))return {x,y,label:id,key:full};
            const position=nearby(x,y,width,39);
            if(position)return {...position,label:id,key:full};
            throw new Error('Для подписей мало места. Выберите больший лист или измените ориентацию.');
        });
        return [...annotations,...objects];
    }
    function buildPlanSvg(project,options={}) {
        const api=typeof module!=='undefined'&&module.exports?{...require('./catalog.js'),...require('./shapes.js'),...require('./geometry.js')}:globalThis.YardMap;
        if(!project.plot)throw new Error('Сначала создайте участок.');
        const paper=options.paper??'A4',orientation=options.orientation??'landscape';
        if(!['A4','A3'].includes(paper)||!['landscape','portrait'].includes(orientation))throw new Error('Бумага: A4/A3, книжная или альбомная.');
        const dimensions=paper==='A4'?[210,297]:[297,420];
        const [widthMm,heightMm]=orientation==='landscape'?[dimensions[1],dimensions[0]]:dimensions;
        const characters=[...project.name],titleRows=[],titleWidth=Math.floor((widthMm-20)/5);
        for(let i=0;i<characters.length;i+=titleWidth)titleRows.push(characters.slice(i,i+titleWidth).join(''));
        const headerExtra=(titleRows.length-1)*6;
        const placed=project.objects.filter(o=>o.status==='placed'),rects=placed.map(api.objectRect);
        for(const c of project.assessment?.constraints??[])rects.push({left:Math.min(c.x1,c.x2),right:Math.max(c.x1,c.x2),top:Math.min(c.y1,c.y2),bottom:Math.max(c.y1,c.y2)});
        const left=Math.min(0,...rects.map(r=>r.left)),top=Math.min(0,...rects.map(r=>r.top));
        const right=Math.max(project.plot.width,...rects.map(r=>r.right)),bottom=Math.max(project.plot.length,...rects.map(r=>r.bottom));
        const types=Object.keys(api.definitions).filter(t=>placed.some(o=>o.type===t));
        const constraints=project.assessment?.constraints??[];
        const baseLegend=12+Math.ceil(types.length/2)*5+(constraints.length?5:0),availableWidth=widthMm-30;
        const edges=api.plotEdges(project.plot);
        const ids=new Map(project.objects.map((object,index)=>[object,'№'+(index+1)]));
        const notes=[
            ...edges.map((e,i)=>({id:'С'+(i+1),x:(e.a.x+e.b.x)/2,y:(e.a.y+e.b.y)/2,value:`${e.length.toFixed(2)} м${e.border?' · '+api.borderLabels[e.border]:''}`})),
            ...constraints.map((c,i)=>({id:'Л'+(i+1),x:(c.x1+c.x2)/2,y:(c.y1+c.y2)/2,value:c.name}))
        ];
        const requested=options.scale??'fit';
        // A 1 mm span leaves room for both 0.4 mm outlines, even at 150 dpi.
        // Check the plot itself, not the extent of external objects and lines.
        const minSpanMm=1;
        const maximumScale=Math.min(project.plot.width,project.plot.length)*1000/minSpanMm;
        let legendHeight=baseLegend,scale,factor,tx,ty,labels,rows;
        const columnWidth=(widthMm-20)/2;
        // Grow the key only when needed. Recheck collisions after the drawing moves.
        for(;;){
            const availableHeight=heightMm-48-legendHeight-headerExtra;
            if(availableHeight<30)throw new Error('Расшифровка номеров не помещается. Выберите больший лист или сократите названия.');
            const minimumScale=Math.max((right-left)*1000/availableWidth,(bottom-top)*1000/availableHeight);
            const fitScale=Math.max(10,Math.ceil(minimumScale/10)*10);
            scale=requested==='fit'?fitScale:requested;
            if(!Number.isFinite(scale)||scale<=0)throw new PlanScaleError('Введите положительное число или очистите поле для автоматического подбора.');
            if(minimumScale>maximumScale)
                throw new PlanScaleError('При вписывании плана границы участка неразличимы. Выберите больший лист, смените ориентацию или проверьте удалённые объекты и линии.');
            const hint=fitScale<=maximumScale?' Либо очистите поле для автоматического подбора.':'';
            if(scale>maximumScale){
                const reason='На листе границы участка неразличимы. Ширина или длина участка меньше 1 мм.';
                throw new PlanScaleError(reason+` Укажите знаменатель не больше ${maximumScale}.`+hint);
            }
            if(scale+1e-9<minimumScale)throw new PlanScaleError(`План не помещается. Укажите знаменатель от ${Math.ceil(minimumScale)} (1:${Math.ceil(minimumScale)}).`+hint);
            factor=1000/scale;
            tx=15-left*factor+(availableWidth-(right-left)*factor)/2;
            ty=27+headerExtra-top*factor+(availableHeight-(bottom-top)*factor)/2;
            const annotations=notes.map(n=>({...n,x:tx+n.x*factor,y:ty+n.y*factor-2.5}));
            labels=placeLabels(annotations,placed.map((o,i)=>{
                const r=rects[i];
                return {x:tx+(r.left+r.right)*factor/2,y:ty+(r.top+r.bottom)*factor/2,
                    name:(o.assessment?.ownership==='neighbor'?'Сосед: ':'')+o.name,id:ids.get(o)};
            }),{left:10,right:widthMm-10,top:22+headerExtra,bottom:heightMm-legendHeight-17});
            rows=[[],[]];
            for(const {key} of labels)if(key){
                const chars=[...key];
                if(chars.length*2.7<columnWidth-4){
                    rows[rows[0].length<=rows[1].length?0:1].push(key);
                }else{
                    const start=Math.max(rows[0].length,rows[1].length);
                    rows[0].length=start;
                    while(chars.length)rows[0].push(chars.splice(0,Math.floor((widthMm-20)/2.7)).join(''));
                    rows[1].length=rows[0].length;
                }
            }
            const needed=baseLegend+5*Math.max(rows[0].length,rows[1].length);
            if(needed<=legendHeight)break;
            legendHeight=needed;
        }
        const background=project.background;
        if(background?.visible&&!background.dataUrl)throw new Error('Изображение подложки отсутствует. Загрузите его повторно или скройте подложку.');
        const text=(x,y,value,size=3,extra='')=>`<text x="${number(x)}" y="${number(y)}" font-size="${number(size)}" ${extra}>${escapeXml(value)}</text>`;
        const points=api.plotEdges(project.plot).map(e=>`${number(e.a.x)},${number(e.a.y)}`).join(' ');
        const scaleLabel=`1:${scale}`;
        const parts=[`<svg xmlns="http://www.w3.org/2000/svg" width="${widthMm}mm" height="${heightMm}mm" viewBox="0 0 ${widthMm} ${heightMm}">`,
            '<rect width="100%" height="100%" fill="white"/>',`<g font-family="Arial, sans-serif" fill="#263238">`,
            ...titleRows.map((row,i)=>text(10,12+i*6,row,5)),text(10,19+headerExtra,`${paper} · ${orientation==='landscape'?'альбомная':'книжная'} · ${widthMm} × ${heightMm} мм · Масштаб ${scaleLabel} · Участок ${api.plotArea(project.plot).toFixed(2)} м²`),
            `<defs><clipPath id="plot-clip"><polygon points="${points}"/></clipPath></defs>`,
            `<g transform="translate(${number(tx)} ${number(ty)}) scale(${number(factor)})">`,
            `<polygon points="${points}" fill="#f0f7ed"/>`];
        if(background?.visible)parts.push(`<image href="${escapeXml(background.dataUrl)}" x="${number(background.x)}" y="${number(background.y)}" width="${number(background.pixelWidth*background.metresPerPixel)}" height="${number(background.pixelHeight*background.metresPerPixel)}" opacity="${background.opacity}" preserveAspectRatio="none" clip-path="url(#plot-clip)"/>`);
        parts.push(`<polygon points="${points}" fill="none" stroke="#263238" stroke-width="${number(.4/factor)}"/>`);
        for(const o of placed) {
            const r=api.objectRect(o),color=api.definitions[o.type].color,stroke=.3/factor;
            if(o.geometry?.kind==='circle')parts.push(`<circle cx="${number(o.x)}" cy="${number(o.y)}" r="${number(o.geometry.radius)}" fill="${color}" stroke="#37474f" stroke-width="${number(stroke)}"/><circle cx="${number(o.x)}" cy="${number(o.y)}" r="${number(.6/factor)}" fill="#37474f"/>`);
            else if(o.geometry?.kind==='line'){const [a,b]=api.linePoints(o);parts.push(`<line x1="${number(a.x)}" y1="${number(a.y)}" x2="${number(b.x)}" y2="${number(b.y)}" stroke="${color}" stroke-width="${number(.8/factor)}"/>`);}
            else parts.push(`<rect x="${number(r.left)}" y="${number(r.top)}" width="${number(r.right-r.left)}" height="${number(r.bottom-r.top)}" fill="${color}" stroke="#37474f" stroke-width="${number(stroke)}"/>`);
        }
        for(const c of constraints)parts.push(`<line x1="${c.x1}" y1="${c.y1}" x2="${c.x2}" y2="${c.y2}" stroke="#a1487d" stroke-dasharray="${number(1/factor)} ${number(1/factor)}" stroke-width="${number(.35/factor)}"/>`);
        parts.push('</g>');
        const halo='text-anchor="middle" paint-order="stroke" stroke="white" stroke-width=".65"';
        for(const l of labels)if(l.sourceX!==undefined)
            parts.push(`<path d="M${number(l.sourceX)} ${number(l.sourceY)} L${number(l.x)} ${number(l.y)}" stroke="#37474f" stroke-width=".25"/>`);
        labels.forEach((l,i)=>parts.push(text(l.x,l.y+.9,l.label,i<notes.length?2.7:2.6,halo)));
        const legendY=heightMm-legendHeight-12;
        parts.push(text(10,legendY,'Легенда',3.5));
        types.forEach((type,i)=>{const x=10+(i%2)*(widthMm/2),y=legendY+6+Math.floor(i/2)*5;parts.push(`<rect x="${x}" y="${y-3}" width="3" height="3" fill="${api.definitions[type].color}"/>`,text(x+5,y,`${api.definitions[type].name}: ${placed.filter(o=>o.type===type).length}`));});
        if(constraints.length)parts.push(text(10,legendY+6+Math.ceil(types.length/2)*5,`Ограничения: ${constraints.length} (фиолетовый пунктир).`));
        rows.forEach((column,i)=>column.forEach((row,j)=>parts.push(text(10+i*columnWidth,legendY+baseLegend-6+j*5,row,2.7))));
        // A physical 25–50 mm bar, with a round world length, independent of viewport zoom.
        const world=scale*.04,unit=10**Math.floor(Math.log10(world)),barMetres=Math.floor(world/unit)*unit,barWidth=barMetres*factor;
        const barY=heightMm-10;parts.push(`<line x1="10" y1="${barY}" x2="${number(10+barWidth)}" y2="${barY}" stroke="black" stroke-width=".7"/>`,text(10,barY-3,`Масштабная линейка: ${number(barMetres)} м`,2.8));
        parts.push(text(widthMm/2,barY,`В ожидании: ${project.objects.length-placed.length}. Печать: 100%, без подгонки.`,2.8),'</g></svg>');
        return {svg:parts.join('\n'),widthMm,heightMm,scale,scaleLabel,paper,orientation};
    }
    const api={buildPlanSvg,PlanScaleError,escapeXml,pngWithResolution,buildPrintDocument};
    if(typeof module!=='undefined'&&module.exports)module.exports=api;else Object.assign(globalThis.YardMap ||= {},api);
})();
