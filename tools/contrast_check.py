"""Developer tool: check that text is readable (WCAG AA contrast) on every page in every theme.

Not needed to run the planner. Requires:  pip install playwright  and Chrome/Chromium.
  1. python3 run.py --no-browser --port 8123
  2. python3 tools/contrast_check.py [http://127.0.0.1:8123/]
Prints one line per kind of hard-to-read text: theme, contrast, the minimum needed, count, element, example, pages.
No output means every theme passes. Gradient and image backgrounds are skipped.
"""
import os, shutil
import asyncio, sys
from playwright.async_api import async_playwright
ROUTES=["","players","planner","fixtures","teams","matches","gameweek","prices","season","league","top"]
THEMES=["floodlight","chalk","midnight","claret","programme","cyber"]
JS=r"""
() => {
 const parse=c=>{const m=c.match(/[\d.]+/g);if(!m)return null;const v=m.map(Number);const k=c.startsWith("color(")?255:1;return [v[0]*k,v[1]*k,v[2]*k,v.length>3?v[3]:1]};
 const lum=([r,g,b])=>{const f=x=>{x/=255;return x<=0.03928?x/12.92:Math.pow((x+0.055)/1.055,2.4)};return 0.2126*f(r)+0.7152*f(g)+0.0722*f(b)};
 const blend=(top,bot)=>{const a=top[3];return [top[0]*a+bot[0]*(1-a),top[1]*a+bot[1]*(1-a),top[2]*a+bot[2]*(1-a),1]};
 const bgOf=el=>{const st=[];let e=el;while(e&&e.nodeType===1){const cs=getComputedStyle(e);if(cs.backgroundImage&&cs.backgroundImage!=='none'&&e!==document.body&&e!==document.documentElement&&!cs.backgroundImage.includes('gradient'))return null;const c=parse(cs.backgroundColor);if(c&&c[3]>0)st.push(c);if(c&&c[3]>=1)break;e=e.parentElement}
   let b=[255,255,255,1];if(!st.length||st[st.length-1][3]<1){b=parse(getComputedStyle(document.documentElement).backgroundColor)||b;if(b[3]<1)b=[255,255,255,1]}
   for(let i=st.length-1;i>=0;i--)b=blend(st[i],b);return b};
 const out=[];
 const walker=document.createTreeWalker(document.body,NodeFilter.SHOW_TEXT);
 const seen=new Set();
 while(walker.nextNode()){const t=walker.currentNode;if(!t.textContent.trim())continue;const el=t.parentElement;if(seen.has(el))continue;seen.add(el);
  const r=el.getBoundingClientRect();if(r.width===0||r.height===0)continue;const cs=getComputedStyle(el);if(cs.visibility==='hidden'||parseFloat(cs.opacity)<0.95)continue;
  let o=1,e=el;while(e){o*=parseFloat(getComputedStyle(e).opacity);e=e.parentElement}if(o<0.95)continue;
  const fg=parse(cs.color);const bg=bgOf(el);if(!fg||!bg)continue;const f=blend(fg,bg);
  const L1=lum(f),L2=lum(bg);const ratio=(Math.max(L1,L2)+0.05)/(Math.min(L1,L2)+0.05);
  const size=parseFloat(cs.fontSize);const bold=parseInt(cs.fontWeight)>=700;const need=(size>=24||(size>=18.66&&bold))?3:4.5;
  if(ratio<need)out.push({cls:(el.className&&el.className.baseVal===undefined?el.className:el.tagName).toString().slice(0,60),tag:el.tagName,text:t.textContent.trim().slice(0,30),ratio:+ratio.toFixed(2),need});
 }
 return out;
}
"""
BASE = sys.argv[1] if len(sys.argv) > 1 else "http://127.0.0.1:8123/"
CHROME = os.environ.get("CHROME_PATH") or shutil.which("google-chrome") or shutil.which("chromium")

async def main():
  async with async_playwright() as p:
    b=await p.chromium.launch(executable_path=CHROME)
    agg={}
    for th in THEMES:
      ctx=await b.new_context(viewport={"width":1440,"height":900})
      await ctx.add_init_script(f"localStorage.setItem('underlap.theme','{th}')")
      pg=await ctx.new_page(); errs=[]
      pg.on("pageerror",lambda e:errs.append(str(e)))
      for r in ROUTES:
        await pg.goto(f"{BASE}#/{r}"); await pg.wait_for_timeout(1800)
        for f in await pg.evaluate(JS):
          k=(th,f["cls"],f["tag"]); a=agg.setdefault(k,{"n":0,"min":99,"ex":f["text"],"pages":set(),"need":f["need"]})
          a["n"]+=1;a["min"]=min(a["min"],f["ratio"]);a["pages"].add(r or "overview")
      if errs: print(th,"ERRORS",errs[:3])
      await ctx.close()
    for k,a in sorted(agg.items(),key=lambda x:(x[0][0],x[1]["min"])):
      print(f"{k[0]:10} {a['min']:5} need {a['need']} x{a['n']:3} {k[2]:5} {k[1]:40} '{a['ex']}' {sorted(a['pages'])[:4]}")
    await b.close()
asyncio.run(main())
