"""Summarise the paired nginx observations from browser/cache73.js."""
import csv
import sys
from pathlib import Path
from statistics import median


def summarize(folder):
    with (folder/'samples.csv').open(encoding='utf8') as stream:
        samples = list(csv.DictReader(stream))
    indexed = {(s['engine'], s['kind'], s['mode'], int(s['round'])): s for s in samples}
    if len(indexed) != 160 or len(samples) != 160:
        raise ValueError('Expected 160 distinct visits')
    with (folder/'summary.csv').open('w', newline='', encoding='utf8') as stream:
        writer = csv.writer(stream, lineterminator='\n')
        writer.writerow(['engine','kind','mode','ms','requests','validated','bytes',
                         'html304','html200','paired_delta_ms','faster_pairs'])
        for engine in ['edge','webkit']:
            for kind in ['first','reopen','reload','back']:
                baseline = []
                for mode in ['plain','hashed']:
                    rows = [indexed[engine,kind,mode,i] for i in range(1,11)]
                    values = [median(int(row[key]) for row in rows)
                              for key in ['ms','requests','validated','bytes']]
                    times = [int(row['ms']) for row in rows]
                    differences = [t-b for t,b in zip(times,baseline)]
                    counts = [sum(row['html']==code for row in rows) for code in ['304','200']]
                    paired = [median(differences),sum(d<0 for d in differences)] if differences else ['','']
                    writer.writerow([engine,kind,mode,*values,*counts,*paired])
                    baseline = times


if __name__ == '__main__':
    summarize(Path(sys.argv[1]))
