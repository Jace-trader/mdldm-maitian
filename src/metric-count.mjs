// "1.2万" "578.3 萬" "6,017" "5.3K" → 数字
export function num(s) {
  if (s == null) return null; s = String(s).replace(/,/g, '').trim();
  const m = s.match(/^([\d.]+)\s*(万|萬|亿|K|M|w)?/i); if (!m) return null;
  const k = { '万': 1e4, '萬': 1e4, 'w': 1e4, '亿': 1e8, 'k': 1e3, 'm': 1e6 }[(m[2] || '').toLowerCase()] || 1;
  return Math.round(parseFloat(m[1]) * k);
}

export function xCounts(label, missing = null) {
  const get = pattern => num(label.match(new RegExp(
    '(\\d[\\d,.]*\\s*[KM万萬亿]?)\\s*(?:次|个|則|条)?\\s*(?:' + pattern + ')', 'i'))?.[1]) ?? missing;
  return { views:get('views?|查看|浏览|瀏覽|观看'), likes:get('likes?|点赞|喜歡|喜欢|赞'),
    comments:get('repl(?:y|ies)|回复|回覆'), favorites:get('bookmarks?|书签|書籤|收藏'),
    shares:get('reposts?|转帖|轉發|转发') };
}
