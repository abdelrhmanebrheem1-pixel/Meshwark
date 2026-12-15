import {DatabaseSync} from 'node:sqlite';
export function makeD1(){const s=new DatabaseSync(':memory:');s.exec('PRAGMA foreign_keys=ON');
const stmt=(sql,b=[])=>({bind:(...a)=>stmt(sql,a),
 run:async()=>{const r=s.prepare(sql).run(...b);return{meta:{changes:Number(r.changes)},success:true}},
 first:async()=>s.prepare(sql).get(...b)??null,
 all:async()=>({results:s.prepare(sql).all(...b)}),_x:()=>s.prepare(sql).run(...b)});
return{prepare:q=>stmt(q),exec:q=>s.exec(q),
 batch:async(l)=>{s.exec('BEGIN');try{const o=l.map(x=>{const r=x._x();return{meta:{changes:Number(r.changes)},success:true}});s.exec('COMMIT');return o}catch(e){s.exec('ROLLBACK');throw e}}}}
