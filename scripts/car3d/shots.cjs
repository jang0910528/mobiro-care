const {chromium}=require('playwright'),http=require('http'),fs=require('fs'),D=process.env.S+'/guide/';
const d=6.4,h=1.15,k=Math.SQRT1_2*d,L=[0,.62,0];
const V={front:[[d,h,0],L],cover:[[k,h+.3,-k],L],left:[[0,h,-d-.6],L],rear_left:[[-k,h+.3,-k],L],rear:[[-d,h,0],L],rear_right:[[-k,h+.3,k],L],right:[[0,h,d+.6],L],front_right:[[k,h+.3,k],L],
seat_driver:[[.95,1.3,.5],[-.2,.72,-.4]],seat_passenger:[[.95,1.3,-.5],[-.2,.72,.4]],seat_rear:[[.15,1.42,-.02],[-1.1,.78,0]],dash:[[-.35,1.2,-.35],[.7,.95,-.35]],engine:[[3.3,2.2,-.5],[1.42,.72,0],['hood']],trunk:[[-4.4,2,-.6],[-1.7,.75,0],['trunk']],
tire_fl:[[1.7,.6,-3.0],[1.275,.36,-.86]],tire_fr:[[1.7,.6,3.0],[1.275,.36,.86]],tire_rl:[[-1.7,.6,-3.0],[-1.275,.36,-.86]],tire_rr:[[-1.7,.6,3.0],[-1.275,.36,.86]],under:[[2.6,-2.5,-2.7],[0,.3,0]]};
(async()=>{const s=http.createServer((q,r)=>{const f=D+(q.url==='/'?'index.html':q.url.slice(1));fs.readFile(f,(e,b)=>{r.writeHead(e?404:200,{'content-type':f.endsWith('js')?'text/javascript':f.endsWith('html')?'text/html':'application/octet-stream'});r.end(b)})}).listen(4777);
const b=await chromium.launch({args:['--use-angle=swiftshader','--enable-unsafe-swiftshader']}),p=await b.newPage({viewport:{width:640,height:440},reducedMotion:'reduce'});p.on('pageerror',e=>console.log(e.message));await p.goto('http://localhost:4777/');await p.waitForFunction('window.ok');
for(const [n,v] of Object.entries(V).filter(([n])=>!process.argv[2]||n.startsWith(process.argv[2]))){await p.evaluate(v=>window.go(v[0],v[1],v[2]??[]),v);await p.waitForTimeout(700);await p.screenshot({path:`${D}${n}.png`})}
await b.close();s.close()})()
