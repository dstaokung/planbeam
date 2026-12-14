const E=require('../js/engine.js');const m=require('../examples/ground-floor.json');
const r=E.analyze(m);
console.log('warnings',r.warnings);
console.log('total',r.totalExternal.toFixed(0),r.totalReact.toFixed(0));
r.columns.forEach(c=>console.log(c.col.id,c.R.toFixed(0)));
Object.values(r.groups).sort((a,b)=>a.name.localeCompare(b.name)).forEach(g=>console.log(g.name,g.mp.toFixed(0),g.mn.toFixed(0),g.v.toFixed(0)));
const exp={'1A':5646,'1B':5869,'1C':3819,'2A':7719,'2B':11951,'2C':10169,'2D':6684,'3A':2704,'3B':3962,'3C':4446,'3D':6794};
let bad=0;r.columns.forEach(c=>{if(Math.abs(c.R-exp[c.col.id])>3){bad++;console.log('DIFF',c.col.id)}});
console.log(bad?'FAIL':'OK matches Excel/Python');process.exit(bad?1:0);
