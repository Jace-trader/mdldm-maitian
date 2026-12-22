import fs from 'node:fs';
import path from 'node:path';

// Wall-clock minutes in Asia/Shanghai. Do not convert through the host time zone.
const validTime = value => {
  if (typeof value !== 'string' || !/^[1-9]\d{3}-\d\d-\d\dT\d\d:\d\d$/.test(value)) return false;
  const d = new Date(value+'Z');
  return Number.isFinite(+d) && d.toISOString().slice(0,16) === value;
};
const preferences = ['想讲','备用','太技术','没兴趣'];
const isTopic = k => typeof k === 'string' && /^\d{4}-\d{2}-\d{2}(?:-\d+)?\/\d+$/.test(k);
const isIssue = k => typeof k === 'string' && /^\d+$/.test(k);
const isWork = k => typeof k === 'string' && /^\d+\/[^/]+$/.test(k);
const record = x => x && typeof x === 'object' && !Array.isArray(x);
function validate(plan) {
  return record(plan) && Number.isSafeInteger(plan.version) && plan.version >= 0 &&
    record(plan.marks) && Object.entries(plan.marks).every(([k,v])=>isTopic(k) && preferences.includes(v)) &&
    record(plan.links) && Object.entries(plan.links).every(([k,v])=>isIssue(k) && Array.isArray(v) && v.every(isTopic)) &&
    record(plan.times) && Object.entries(plan.times).every(([k,v])=>isWork(k) && validTime(v));
}

// A single revision covers the issue's topic links and every platform time.
// Nothing here touches the publisher's episodes, tasks or project files.
export function planner(db,stateDir) {
  fs.mkdirSync(stateDir,{recursive:true});
  const backup = path.join(stateDir,'创作计划.json');
  db.exec('CREATE TABLE IF NOT EXISTS zhijie_plan (id INTEGER PRIMARY KEY CHECK(id=1), revision INTEGER NOT NULL, content TEXT NOT NULL)');
  const get = db.prepare('SELECT content FROM zhijie_plan WHERE id=1');
  if (!get.get()) {
    const initial = fs.existsSync(backup)
      ? JSON.parse(fs.readFileSync(backup,'utf8').replace(/^\uFEFF/,''))
      : {version:0,marks:{},links:{},times:{}};
    if (!validate(initial)) throw Error('请检查创作计划备份');
    db.prepare('INSERT INTO zhijie_plan VALUES (1,?,?)').run(initial.version,JSON.stringify(initial));
  }
  const read = () => JSON.parse(get.get().content);
  const commit = db.prepare('UPDATE zhijie_plan SET revision=?,content=? WHERE id=1 AND revision=?');
  const invalid = {status:400,error:'请检查选题、期号及排期时间'};
  const stale = {status:409,error:'计划或原稿已变化，请刷新后重试'};
  function update(input,library) {
    const plan = read();
    if (!record(input) || !Number.isSafeInteger(input.version)) return invalid;
    if (plan.version !== input.version) return stale;
    const exists = key => library.topics.some(t=>t.key===key);
    if (input.action === 'mark') {
      const {topic,mark} = input;
      if (!isTopic(topic) || !(preferences.includes(mark) || mark==='')) return invalid;
      if (mark && !exists(topic)) return stale;
      if (mark) plan.marks[topic]=mark;
      else delete plan.marks[topic];
    } else if (input.action === 'issue') {
      const {issue,topics,times} = input;
      if (!isIssue(issue) || !Array.isArray(topics) || !topics.every(isTopic) || !record(times)) return invalid;
      const works = library.works.filter(w=>w.issue===issue);
      const old = plan.links[issue] || [];
      if (topics.some(k=>!old.includes(k) && (!exists(k) || !works.length))) return stale;
      for (const [key,at] of Object.entries(times)) {
        if (!isWork(key) || !key.startsWith(issue+'/')) return invalid;
        if (at==='') { delete plan.times[key]; continue; }
        if (!validTime(at)) return invalid;
        const work = works.find(w=>w.key===key);
        if (!work || work.published) return stale;
        plan.times[key]=at;
      }
      if (topics.length) plan.links[issue]=[...new Set(topics)];
      else delete plan.links[issue];
    } else return invalid;
    plan.version++;
    if (!commit.run(plan.version,JSON.stringify(plan),input.version).changes) return stale;
    try {
      fs.writeFileSync(backup+'.tmp',JSON.stringify(plan,null,2));
      fs.renameSync(backup+'.tmp',backup);
    } catch { return {status:202,plan,warning:'已保存到数据库，本机备份写入失败'}; }
    return {status:200,plan};
  }
  return {read,update};
}
