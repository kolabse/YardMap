(() => {
    const content=getEl('registry-content'), search=getEl('registry-search');
    const style=document.createElement('style');
    style.textContent=`
        #registry { width:min(94vw,800px); height:90dvh; max-height:90dvh; padding:14px; border:0; border-radius:16px; color:var(--ink); }
        #registry[open] { display:flex; flex-direction:column; gap:10px; }
        #registry header { padding:0; position:static; }
        #registry header,#registry footer,#registry-find { display:flex; align-items:center; justify-content:space-between; gap:6px; }
        #registry h2 { font-size:clamp(17px,4vw,22px); margin:0; }
        #registry-search { flex:1; min-width:0; margin:0; min-height:44px; font-size:16px; padding:8px; }
        #registry-next { margin:0; width:auto; }
        #registry [aria-current] { background:var(--mint); box-shadow:inset 3px 0 var(--accent); padding-left:10px; }
        #registry footer { flex-wrap:wrap; font-size:14px; }
        #registry a { color:var(--accent); text-decoration:underline; }
        #registry-content { overflow:auto; overscroll-behavior:contain; overflow-wrap:anywhere; line-height:1.5; padding:0 4px; }
        #registry h3 { margin:12px 0; font-size:18px; }
        #registry article { border:1px solid var(--line); padding:14px; border-radius:12px; margin-bottom:12px; }
        #registry article > strong { color:var(--accent); }
        #registry article small { display:block; margin-top:10px; font-weight:bold; color:var(--accent-down); }
        #registry p { margin:6px 0 12px; }
        #registry code { white-space:normal; }
        @media(max-height:450px){
            #registry[open] { gap:3px; height:98dvh; max-height:98dvh; padding:5px 12px; }
            #registry h2 { font-size:16px; }
        }
    `;
    registry.append(style);
    function add(parent,tag,text){
        const node=document.createElement(tag);
        if(text) node.textContent=text;
        parent.append(node);
        return node;
    }
    // Only the inline syntax used in placement-rules.md. Never interpret raw HTML.
    function inline(node,text){
        let start=0;
        for(const m of text.matchAll(/\[([^\]]+)\]\((https:\/\/[^)\s]+)\)|\*\*([^*]+)\*\*|\x60([^\x60]+)\x60/g)){
            node.append(text.slice(start,m.index));
            if(m[2]){
                const a=add(node,'a',m[1]);
                a.href=m[2];
                a.target='_blank';
                a.rel='noopener';
            }else add(node,m[3]?'strong':'code',m[3]||m[4]);
            start=m.index+m[0].length;
        }
        node.append(text.slice(start));
    }
    function render(md){
        const doc=document.createDocumentFragment();
        let section=add(doc,'section');
        for(const block of md.trim().split(/\r?\n\s*\n/)){
            if(block.startsWith('# ')){
                getEl('registry-title').textContent=block.slice(2);
            }else if(block.startsWith('## ')){
                section=add(doc,'section');
                add(section,'h3',block.slice(3));
            }else if(block.startsWith('|')){
                const [labels,,...rows]=block.split(/\r?\n/).map(line=>line.slice(1,-1).split('|').map(s=>s.trim()));
                for(const row of rows){
                    const card=add(section,'article');
                    inline(add(card,'strong'),row[0]);
                    row.slice(1).forEach((value,i)=>{
                        add(card,'small',labels[i+1]);
                        inline(add(card,'div'),value);
                    });
                }
            }else if(/^(?:-|\d+\.) /.test(block)){
                const list=add(section,block.startsWith('-')?'ul':'ol');
                for(const item of block.split(/^(?:-|\d+\.) /m).slice(1)) inline(add(list,'li'),item.trim());
            }else inline(add(section,'p'),block);
        }
        content.replaceChildren(doc);
    }
    const bar=document.createElement('div');
    bar.id='registry-find';
    search.replaceWith(bar);
    bar.append(search);
    const next=add(bar,'button','Далее ↓');
    next.id='registry-next';
    next.hidden=true;
    next.setAttribute('aria-label','Далее по результатам поиска');
    const normalize=s=>s.toLowerCase().replace(/\s+/g,' ').trim();
    let matches=[],index=0,pattern;
    function clear(){
        const node=matches[index];
        if(!node) return;
        node.removeAttribute('aria-current');
        for(const mark of node.querySelectorAll('mark')) mark.replaceWith(mark.textContent);
        node.normalize();
    }
    // Keep links and list items intact even when the phrase spans inline elements.
    function highlight(node){
        const hit=pattern.exec(node.textContent);
        if(!hit) return node;
        let start=hit.index,end=start+hit[0].length;
        const walker=document.createTreeWalker(node,NodeFilter.SHOW_TEXT);
        const nodes=[];
        while(walker.nextNode()) nodes.push(walker.currentNode);
        for(const text of nodes){
            if(end<=0) break;
            const len=text.length;
            if(start<len && len){
                const range=document.createRange();
                range.setStart(text,Math.max(0,start));
                range.setEnd(text,Math.min(end,len));
                range.surroundContents(document.createElement('mark'));
            }
            start-=len;
            end-=len;
        }
        return node.querySelector('mark')||node;
    }
    function show(i){
        clear();
        index=i;
        const node=matches[i];
        node.setAttribute('aria-current','true');
        registryStatus.textContent=(i+1)+' из '+matches.length;
        const target=highlight(node);
        if(!i) content.scrollTop=0;
        const offset=target.getBoundingClientRect().top-content.getBoundingClientRect().top;
        if(i || offset+target.offsetHeight>content.clientHeight) content.scrollTop+=offset-12;
    }
    next.onclick=()=>show((index+1)%matches.length);
    search.onkeydown=e=>{
        if(e.isComposing) return;
        if(e.key==='Enter' && !next.hidden){
            e.preventDefault();
            next.click();
        }
        if(e.key==='Escape'){
            e.preventDefault();
            registry.close();
        }
    };
    search.oninput=()=>{
        const query=normalize(search.value);
        const title=normalize(getEl('registry-title').textContent);
        const start=query===title;
        clear();
        pattern=new RegExp(query.replace(/[.*+?^${}()|[\]\\]/g,'\\$&').replace(/ /g,'\\s+'),'i');
        matches=[];
        for(const section of content.children){
            const all=start || !query || normalize(section.querySelector('h3')?.textContent||'').includes(query);
            let visible=false;
            for(const node of section.children){
                if(node.tagName==='H3') continue;
                node.hidden=!all && !normalize(node.textContent).includes(query);
                if(!node.hidden){
                    visible=true;
                    if(query && !start) matches.push(node);
                }
            }
            section.hidden=!visible;
        }
        content.scrollTop=0;
        next.hidden=matches.length<2;
        if(matches.length) show(0);
        else if(query && title.includes(query)){
            for(const node of content.querySelectorAll('[hidden]')) node.hidden=false;
            registryStatus.textContent='Начало документа';
        }else registryStatus.textContent=query?'Ничего не найдено':'';
    };
    let loading=false;
    YardMap.readRegistry=async()=>{
        if(loading) return;
        if(!content.children.length){
            loading=true;
            registryStatus.textContent='Загрузка…';
            try {
                const response=await fetch(getEl('registry-download').href);
                if(!response.ok) throw Error();
                const md=await response.text();
                if(!md.startsWith('# ')) throw Error();
                render(md);
                search.disabled=false;
            }catch{
                registryError();
                return;
            }finally{loading=false;}
        }
        search.value='';
        search.oninput();
    };
})();
