import {readFile} from 'node:fs/promises';
export async function openDesk(page,sessionFile) {
  const {address,key}=JSON.parse(await readFile(sessionFile,'utf8'));
  if(!/^http:\/\/127\.0\.0\.1:\d+\/zhijie\/$/.test(address)||!/^[a-f0-9]{64}$/.test(key))throw Error('Invalid local session');
  try { await page.goto(address+'open?key='+key); }
  catch { throw Error('Could not connect to local workspace'); }
  await page.waitForFunction(()=>!!document.querySelector('#todos'));
}
