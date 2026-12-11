/** 国立国会図書館サーチの OpenSearch の返事（試した結果を縮めたもの） */
export const NDL_RSS_HAKASE = `<?xml version="1.0" encoding="UTF-8"?>
<rss xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcndl="http://ndl.go.jp/dcndl/terms/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" version="2.0">
  <channel>
    <item>
      <title>博士の愛した数式</title>
      <dc:title>博士の愛した数式</dc:title>
      <dcndl:titleTranscription>ハカセ ノ アイシタ スウシキ</dcndl:titleTranscription>
      <dc:creator>小川, 洋子, 1962-</dc:creator>
      <dc:publisher>新潮社</dc:publisher>
      <dcterms:issued>2003.8</dcterms:issued>
      <dc:extent>253p</dc:extent>
      <dc:identifier xsi:type="dcndl:ISBN">4-10-401303-X</dc:identifier>
    </item>
  </channel>
</rss>`

export const NDL_ERROR_429 = '<?xml version="1.0" encoding="UTF-8"?><error><code>429</code><message>Too Many Requests</message></error>'

/** fetch の偽物の返事 */
export function xmlResponse(body: string, status = 200): Response {
  return new Response(body, { status, headers: { 'Content-Type': 'text/xml;charset=UTF-8' } })
}

/** アプリに入っていない本（「博士の」で探したとき、ネットからだけ見つかる本） */
export const NDL_RSS_HAKASE_SHELF = `<?xml version="1.0" encoding="UTF-8"?>
<rss xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcndl="http://ndl.go.jp/dcndl/terms/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" version="2.0">
  <channel>
    <item>
      <title>博士の本棚</title>
      <dc:title>博士の本棚</dc:title>
      <dcndl:titleTranscription>ハカセ ノ ホンダナ</dcndl:titleTranscription>
      <dc:creator>小川, 洋子, 1962-</dc:creator>
      <dc:publisher>新潮社</dc:publisher>
      <dcterms:issued>2007.7</dcterms:issued>
      <dc:extent>253p</dc:extent>
      <dc:identifier xsi:type="dcndl:ISBN">978-4-10-401305-0</dc:identifier>
    </item>
  </channel>
</rss>`
