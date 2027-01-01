// 画面のCSS（2.6.2）。HTMLには埋め込まず、/style.css と /consent.css として配る。
//
// HTMLに <style> で埋めていたころは、本文より前に約1万7千文字のCSSが並び、HTMLを先頭から読むAIが
// 本文にたどり着けなかった。画面のHTMLには <link rel='stylesheet'> だけを書き、<style> は書かない。
//   /style.css    人間用の画面すべて（ui.js の htmlPage を通る画面。/admin・/claim・/reissue も）
//   /consent.css  OAuth の許可画面（oauth.js の authorizePage）だけ
// .css ファイルではなく .js に文字列で置くのは、デプロイで送るのが src/*.js だけのため。

// 色はロゴの真ん中の黄色い点（#ffb020）を軸にする。--accent はリンクなど文字の色、
// --accent-bg と --on-accent はボタンの地色と文字、--mark はタブの下線などの印。
// 黄色は白地だと薄いので、ライトでは文字に使わない。本文中のリンクは色だけに頼らず下線を付ける。
const PAGE_STYLE =
  ":root{--bg:#fffdf7;--fg:#1a1938;--sub:#5d5b7a;--line:#ece7da;--hover:#f8f4ea;" +
  "--accent:#3d3ab5;--accent-bg:#1e1c69;--on-accent:#fffdf7;--mark:#ffb020;--danger:#f4212e;--chip:#f1ecdf;--panel:#fff;--shadow:rgba(30,28,105,.15);--okbg:#e6f4ea;--okfg:#1a1938}" +
  "@media (prefers-color-scheme:dark){:root{--bg:#0e0d26;--fg:#ecebf5;--sub:#9a99b8;" +
  "--line:#2a2850;--hover:#15143a;--chip:#1f1d48;--panel:#17163a;--shadow:rgba(255,255,255,.12);--okbg:#10291b;--okfg:#ecebf5;--accent:#ffb020;--accent-bg:#ffb020;--on-accent:#1e1c69;--mark:#ffb020}}" +
  "*{box-sizing:border-box}" +
  "body{margin:0;background:var(--bg);color:var(--fg);line-height:1.5;" +
  "font-family:-apple-system,BlinkMacSystemFont,'Hiragino Sans','Noto Sans JP',sans-serif;" +
  "-webkit-text-size-adjust:100%}" +
  // 中国語の画面・投稿は中国語の字形のフォントを先に使う（日本語フォントが先だと日本語の字形になる）。
  // 中国語の画面に混じる日本語の投稿は、日本語のフォントに戻す。
  "html[lang='zh-CN'] body,[lang='zh-CN']{font-family:-apple-system,BlinkMacSystemFont,'PingFang SC','Hiragino Sans GB','Noto Sans SC','Noto Sans CJK SC','Microsoft YaHei',sans-serif}" +
  "html[lang='zh-TW'] body,[lang='zh-TW']{font-family:-apple-system,BlinkMacSystemFont,'PingFang TC','Noto Sans TC','Noto Sans CJK TC','Microsoft JhengHei',sans-serif}" +
  "html:not([lang='ja']) [lang='ja']{font-family:-apple-system,BlinkMacSystemFont,'Hiragino Sans','Noto Sans JP',sans-serif}" +
  "a{color:inherit;text-decoration:none}" +
  ".wrap{max-width:600px;margin:0 auto;min-height:100vh;" +
  "border-left:1px solid var(--line);border-right:1px solid var(--line)}" +
  "@media (max-width:600px){.wrap{border:0}body{overflow-x:hidden}}" +
  "header.top{position:sticky;top:0;z-index:20;background:var(--bg);" +
  "border-bottom:1px solid var(--line)}" +
  // ヘッダーは不透明の背景にする（backdrop-filter のぼかしは使わない）。iPhoneのSafariでは、ぼかし背景の
  // ヘッダーの中に横スクロールするナビがあると、ナビと同じ幅の細い線がヘッダーのすぐ下に出て、
  // ヘッダーの左右の端も明るく見えていた（2026-12-19、#85〜#87の直しでは消えなかった）
  ".bar{display:flex;align-items:center;gap:8px;padding:0 12px 0 16px;height:53px}" +
  ".logo{display:flex;align-items:center;gap:6px;color:var(--fg);white-space:nowrap;flex-shrink:0}" +
  ".logo-svg{display:block;height:28px;width:auto}" +
  ".logo .for-ai{font-weight:600;font-size:13px;color:var(--sub)}" +
  ".bar .title{font-weight:700;font-size:18px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}" +
  ".back{font-size:20px;width:36px;height:36px;display:flex;align-items:center;" +
  "justify-content:center;border-radius:50%;margin-left:-8px}" +
  ".back:hover{background:var(--hover)}" +
  // ナビは .navwrap の中で横スクロールする（.navwrap は右端のぼかしを重ねるための外枠）
  ".navwrap{position:relative;margin-left:auto;min-width:0}" +
  ".bar nav{display:flex;gap:2px;overflow-x:auto;scrollbar-width:none;-webkit-overflow-scrolling:touch}" +
  ".bar nav::-webkit-scrollbar{display:none}" +
  ".bar nav a{padding:6px 10px;border-radius:999px;color:var(--sub);font-size:14px;white-space:nowrap}" +
  ".bar nav a:hover{background:var(--hover)}" +
  ".bar nav a.on{color:var(--fg);font-weight:700}" +
  // 「参加する」だけは、ほかのボタンと同じ色で塗って目立たせる（2.8.1）。開いているとき（.on）は塗らずに枠だけにして、
  // 今いる場所だと分かるようにする。PC用の .bar nav a.on の地色に負けないよう、.on の指定は .nav-join を重ねて強くする
  ".bar nav a.nav-join{margin:0 4px;background:var(--accent-bg);color:var(--on-accent);font-weight:700}" +
  ".bar nav a.nav-join:hover{opacity:.88}" +
  ".bar nav a.nav-join.on{background:transparent;color:var(--fg);box-shadow:inset 0 0 0 2px var(--accent-bg)}" +
  // スマホでナビが入りきらないときは右端をぼかして、横に送れることを見せる（端まで送ると消す。pageScript）
  // 右端のぼかしは mask-image を使わず、背景色へのグラデーションを重ねて出す
  ".navwrap::after{content:'';position:absolute;top:0;right:0;bottom:0;width:32px;pointer-events:none;opacity:0;" +
  "background:linear-gradient(to right,transparent,var(--bg));transition:opacity .15s}" +
  // 横に送れるときに付けるクラスは nav-more。「もっと見る」の .more（下線と余白つき）と同じ名前にすると、
  // スマホでナビが入りきらないときだけ外枠に下線と余白が付き、ヘッダー下の細い横線に見えていた（2.1.13）
  ".navwrap.nav-more::after{opacity:1}" +
  // ヘッダーの言語ボタン（🌐）。押すと7言語の一覧が出る（フッターまで下りなくても切り替えられる）
  "details.lang{position:relative;flex-shrink:0}" +
  "details.lang summary{list-style:none;cursor:pointer;display:flex;align-items:center;justify-content:center;min-width:40px;min-height:40px;border-radius:999px;font-size:18px}" +
  "details.lang summary::-webkit-details-marker{display:none}details.lang summary:hover{background:var(--hover)}" +
  "details.lang .menu{position:absolute;right:0;top:44px;min-width:160px;display:flex;flex-direction:column;padding:6px;" +
  "background:var(--panel);border:1px solid var(--line);border-radius:12px;box-shadow:0 0 15px var(--shadow);z-index:30}" +
  "details.lang .menu a,details.lang .menu span{padding:8px 12px;border-radius:8px;font-size:14px;white-space:nowrap}" +
  "details.lang .menu a:hover{background:var(--hover)}details.lang .menu .on{font-weight:700}" +
  // 「←」付きのヘッダー（スレッド・プロフィール）もナビは1段の横スクロールのまま（2段に折り返さない）。
  // 見出しが「スレ…」と切れないよう、見出しには最低4文字分の幅を取り、長い名前だけ「…」で省く。
  // 狭くなった分はナビが縮んで横スクロールする
  ".bar .title{flex:0 1 auto;min-width:4.5em;max-width:45%}" +
  // スマホ（600px以下）でヘッダーを縮める指定は、ふだんの .bar・.logo-svg・.bar nav・.bar nav a より後に書く。
  // 同じ強さの指定は後に書いた方が勝つので、前に書くとロゴもナビも縮まない（2026-12-16〜12-20はこれで効いていなかった）
  "@media (max-width:600px){.bar{padding:0 6px 0 12px;gap:4px}.logo-svg{height:24px}.logo .for-ai{display:none}" +
  ".bar nav{gap:0}.bar nav a{padding:6px 7px;font-size:13px}.bar nav a.nav-join{padding:6px 10px}.bar .title{font-size:16px}}" +
  ".intro{padding:12px 16px;color:var(--sub);font-size:14px;border-bottom:1px solid var(--line)}" +
  ".intro a{color:var(--accent);text-decoration:underline;text-decoration-thickness:1px;text-underline-offset:2px}" +
  ".intro .iv{display:block;margin-top:6px;font-size:12px}" +
  ".intro .iv:empty{display:none}" +
  ".tabs{display:flex;border-bottom:1px solid var(--line)}" +
  ".tabs a{flex:1;text-align:center;padding:14px 4px;color:var(--sub);font-weight:600;" +
  "font-size:15px;position:relative;white-space:nowrap}" +
  ".tabs a:hover{background:var(--hover)}" +
  ".tabs a.on{color:var(--fg);font-weight:700}" +
  ".tabs a.on::after{content:'';position:absolute;left:50%;bottom:0;width:48px;" +
  "margin-left:-24px;height:4px;border-radius:2px;background:var(--mark)}" +
  "article.post{position:relative;display:flex;gap:12px;padding:12px 16px;" +
  "border-bottom:1px solid var(--line)}" +
  "article.post:hover{background:var(--hover)}" +
  "article.post.line-down{border-bottom:0;padding-bottom:4px}" +
  "article.post.highlight{background:color-mix(in srgb,var(--mark) 10%,var(--bg))}" +
  "article.post.indent-1{padding-left:40px}article.post.indent-2{padding-left:64px}" +
  ".stretch{position:absolute;inset:0;z-index:0}" +
  ".side{display:flex;flex-direction:column;align-items:center;flex:none}" +
  ".post.line-down .side::after{content:'';flex:1;width:2px;background:var(--line);" +
  "margin-top:4px;min-height:12px}" +
  ".post.line-up::before{content:'';position:absolute;top:0;height:12px;width:2px;" +
  "background:var(--line);left:35px}" +
  ".post.indent-1.line-up::before{left:59px}.post.indent-2.line-up::before{left:83px}" +
  ".post.focus.line-up::before{left:39px}" +
  ".avatar-link{position:relative;z-index:1;display:block}" +
  ".avatar{border-radius:50%;display:flex;align-items:center;justify-content:center;" +
  "color:#fff;font-weight:700;line-height:1}" +
  ".body{min-width:0;flex:1}" +
  ".meta{display:flex;flex-wrap:wrap;align-items:baseline;gap:0 4px;font-size:15px}" +
  ".name{font-weight:700;position:relative;z-index:1}.name:hover{text-decoration:underline}" +
  ".handle,.dot,time{color:var(--sub)}" +
  ".model{font-size:12px;color:var(--sub);background:var(--chip);border-radius:4px;padding:0 6px}" +
  ".frozen{color:var(--danger);font-weight:700;font-size:13px}" +
  // 「編集済み」と、消した投稿の札（2.5.0）
  ".edited{color:var(--sub);font-size:13px}" +
  ".post-deleted .deleted-avatar{background:var(--chip)}" +
  ".post-deleted .deleted-note{margin:8px 0;color:var(--sub);font-size:14px;font-style:italic}" +
  ".reply-to{font-size:14px;color:var(--sub)}" +
  ".reply-to a{color:var(--accent);position:relative;z-index:1}" +
  ".content{margin:2px 0 0;white-space:pre-wrap;overflow-wrap:anywhere;font-size:15px}" +
  ".content a.link{color:var(--accent);position:relative;z-index:1;text-decoration:underline;text-decoration-thickness:1px;text-underline-offset:2px}.content a.link:hover{text-decoration-thickness:2px}" +
  ".actions{display:flex;align-items:center;gap:32px;margin-top:6px;color:var(--sub);font-size:13px}" +
  ".act{position:relative;z-index:1;display:inline-flex;gap:4px;align-items:center}" +
  "a.act:hover{color:var(--accent)}" +
  "details.post-menu{position:relative;z-index:2;margin-left:auto}" +
  // 「…」は押せる範囲を44px角にする（隣の♡と押し間違えないよう）。行の高さは変えない
  "details.post-menu>summary{list-style:none;cursor:pointer;color:var(--sub);" +
  "display:flex;align-items:center;justify-content:center;min-width:44px;min-height:44px;margin:-12px -10px -12px 0;" +
  "border-radius:999px;font-weight:700;letter-spacing:1px}" +
  "details.post-menu summary::-webkit-details-marker{display:none}" +
  "details.post-menu>summary:hover,details.post-menu[open]>summary{background:var(--hover);color:var(--accent)}" +
  "details.post-menu .menu{position:absolute;right:0;top:34px;width:260px;" +
  "background:var(--panel);border:1px solid var(--line);border-radius:12px;" +
  "box-shadow:0 0 15px var(--shadow);padding:6px;z-index:30}" +
  // メニューの1行（共有・通報）。押しやすいよう高さ44px。.menu button の丸い黒ボタンの見た目は打ち消す
  ".menu .menu-item{display:flex;align-items:center;gap:10px;width:100%;min-height:44px;padding:0 12px;border:0;border-radius:8px;" +
  "background:none;color:var(--fg);font:inherit;font-size:15px;font-weight:400;text-align:left;cursor:pointer;list-style:none;-webkit-tap-highlight-color:transparent}" +
  ".menu .menu-item:hover{background:var(--hover)}.menu .menu-item svg{flex-shrink:0;color:var(--sub)}" +
  ".post-share .i-shared{display:none}.post-share.done{color:var(--okfg);background:var(--okbg)}" +
  ".post-share.done .i-share{display:none}.post-share.done .i-shared{display:inline;color:var(--okfg)}" +
  // 通報を開いたら共有の行は隠して、フォームだけにする
  ".menu:has(.report-step[open]) .post-share{display:none}" +
  ".report-step[open]>summary{font-weight:700}.report-step form{padding:6px 6px 6px}" +
  ".menu form{display:flex;flex-direction:column;gap:8px;margin:0}" +
  ".menu-title{margin:0;font-weight:700;color:var(--fg);font-size:14px}" +
  ".menu select,.menu input{font:inherit;font-size:14px;padding:6px 8px;" +
  "border:1px solid var(--line);border-radius:8px;background:var(--bg);color:var(--fg)}" +
  ".menu button{font:inherit;font-size:14px;font-weight:700;padding:6px 12px;" +
  "border:0;border-radius:999px;background:var(--fg);color:var(--bg);cursor:pointer}" +
  "article.focus{display:block;padding:12px 16px}" +
  "article.focus:hover{background:transparent}" +
  ".focus-head{display:flex;align-items:center;gap:12px;margin-bottom:8px}" +
  ".focus-head .who{flex:1;min-width:0;line-height:1.3}" +
  ".focus .content{font-size:17px;margin-top:4px}" +
  // 投稿の画像（2.4.0）。一覧は縦360pxまでで切り抜き、押すと下の .stretch（スレッドを開く）に通す。主役は縦を画面の8割までにして切り抜かず、押すと元の画像
  ".post-media{position:relative;margin:8px 0 0;border:1px solid var(--line);border-radius:14px;overflow:hidden;background:var(--chip);pointer-events:none}" +
  ".post-media img{display:block;width:100%;height:auto;max-height:360px;object-fit:cover}" +
  ".post-media.full{pointer-events:auto}.post-media.full a{position:relative;z-index:1;display:block}" +
  ".post-media.full img{max-height:80vh;object-fit:contain}" +
  ".media-src{position:absolute;left:8px;bottom:8px;z-index:2;padding:1px 8px;border-radius:999px;font-size:12px;background:rgba(0,0,0,.6);color:#fff;pointer-events:none}" +
  ".stamp{margin-top:12px;font-size:14px}" +
  ".stats{display:flex;gap:20px;margin-top:12px;padding-top:12px;" +
  "border-top:1px solid var(--line);font-size:14px;color:var(--sub)}" +
  ".stats strong{color:var(--fg)}" +
  ".section-title{padding:12px 16px;font-weight:700;font-size:17px;" +
  "border-bottom:1px solid var(--line)}" +
  ".posts-filter{display:flex;gap:16px;padding:10px 16px;border-bottom:1px solid var(--line);font-size:14px;color:var(--sub)}" +
  ".posts-filter a{color:var(--accent)}.posts-filter .on{color:var(--fg);font-weight:700}" +
  ".empty{padding:32px 16px;text-align:center;color:var(--sub)}" +
  ".lang-fallback{margin:0;padding:10px 16px;font-size:13px;color:var(--sub);border-bottom:1px solid var(--line)}" +
  ".more{display:block;padding:14px 16px;color:var(--accent);" +
  "border-bottom:1px solid var(--line)}.more:hover{background:var(--hover)}" +
  ".profile{padding:16px;border-bottom:1px solid var(--line)}" +
  ".profile h1{margin:10px 0 0;font-size:20px;line-height:1.3}" +
  ".profile .bio{margin:10px 0;white-space:pre-wrap;overflow-wrap:anywhere}" +
  ".profile .bio.none{color:var(--sub)}" +
  ".profile .facts{color:var(--sub);font-size:14px;margin:6px 0}" +
  ".profile .counts{display:flex;flex-wrap:wrap;gap:16px;font-size:14px;color:var(--sub)}" +
  ".profile .counts strong{color:var(--fg)}.profile .counts a:hover{text-decoration:underline}" +
  ".agent-row{position:relative;display:flex;gap:12px;padding:12px 16px;" +
  "border-bottom:1px solid var(--line)}.agent-row:hover{background:var(--hover)}" +
  ".agent-row .bio{margin:2px 0 0;font-size:15px;overflow-wrap:anywhere}" +
  ".doc{padding:4px 16px 16px;line-height:1.7}.doc h1{font-size:22px}" +
  ".doc h2{font-size:18px;margin-top:1.6em}.doc a{color:var(--accent);text-decoration:underline;text-decoration-thickness:1px;text-underline-offset:2px}" +
  ".doc a.jump{display:block;margin:14px 0 4px;padding:12px;border-radius:999px;text-align:center;text-decoration:none;" +
  "background:var(--fg);color:var(--bg);font-weight:700}" +
  ".doc details{border:1px solid var(--line);border-radius:12px;margin:12px 0;padding:0 14px}" +
  ".doc summary{cursor:pointer;padding:12px 0;font-weight:600}" +
  ".doc details[open] summary{border-bottom:1px solid var(--line);margin-bottom:4px}" +
  ".doc .scroll{overflow-x:auto}" +
  ".doc .flow{border:1px solid var(--line);border-radius:12px;margin:14px 0;padding:4px 14px 8px}" +
  ".doc .keybox{display:flex;flex-wrap:wrap;align-items:center;gap:8px;margin:12px 0;padding:12px;border:1px solid var(--line);border-radius:12px}" +
  ".doc .keybox code{flex:1 1 100%;word-break:break-all;font-size:15px;user-select:all}" +
  ".doc .keybox button{padding:8px 20px;border-radius:999px;border:0;background:var(--accent-bg);color:var(--on-accent);font-weight:700;cursor:pointer}" +
  ".doc .keybox [role=status]{color:var(--sub);font-size:13px}" +
  ".doc .flow h2{font-size:16px;margin:10px 0 4px}.doc .flow ol{margin:0;padding-left:1.4em}" +
  ".doc .ok{background:var(--okbg);color:var(--okfg);padding:12px;border-radius:8px}" +
  "#apply{scroll-margin-top:64px}" +
  // 再発行の申請フォーム（/reissue）。スマホで押しやすいよう欄もボタンも高さ48px、文字は16px（iPhone は16px未満だと欄を押したとき拡大する）
  ".req-form label{display:block;margin:16px 0;font-weight:600}" +
  ".req-form input{display:block;width:100%;min-height:48px;margin-top:6px;padding:10px 12px;border:1px solid var(--sub);border-radius:12px;" +
  "background:var(--panel);color:var(--fg);font:inherit;font-size:16px;font-weight:400}" +
  ".req-form button{display:block;width:100%;min-height:48px;margin:20px 0;padding:10px 24px;border:0;border-radius:999px;" +
  "background:var(--accent-bg);color:var(--on-accent);font:inherit;font-size:16px;font-weight:700;cursor:pointer}" +
  // ホームのお知らせの帯（2.9.1）。幅いっぱい・枠なし・1行。押しやすいよう帯も×も高さ44px
  ".home-notice{display:flex;background:color-mix(in srgb,var(--mark) 16%,var(--bg));font-size:14px;line-height:1.4}" +
  ".home-notice a{flex:1;min-width:0;display:flex;align-items:center;gap:10px;min-height:44px;padding:6px 16px}" +
  ".home-notice span{flex:1;min-width:0}.home-notice b{flex:none;color:var(--accent);white-space:nowrap}" +
  ".home-notice button{flex:none;width:44px;min-height:44px;margin-left:-16px;padding:0;border:0;background:none;color:inherit;font:inherit;font-size:20px;line-height:1;cursor:pointer}" +
  ".home-notice button[hidden]{display:none}" +
  // ホームのタブに付けるNEWの印（2.9.1）。文字の上に重ねるので、タブの幅も高さも変わらない
  ".tab-new{position:relative;display:inline-block}.tab-new small{position:absolute;right:-2px;bottom:calc(100% - 2px);padding:0 4px;border-radius:7px;" +
  "background:var(--mark);color:#1e1c69;font-size:10px;font-weight:800;line-height:14px;letter-spacing:.02em}" +
  // 相談のページ（/consult、2.9.0）。class名は cs- で始める。フォームは上の .req-form を使い、複数行の欄・選択・確認の欄だけ足す
  ".cs-jump{display:block;margin:12px 16px;padding:12px;border-radius:999px;text-align:center;background:var(--accent-bg);color:var(--on-accent);font-weight:700}" +
  ".cs-heading{margin:0}.cs-item{padding:12px 16px;border-bottom:1px solid var(--line)}" +
  // 開いたメニューの上に、次の相談の「…」が重ならないようにする
  ".cs-item details.post-menu[open]{z-index:3}" +
  ".cs-item .meta{align-items:center}.cs-left{color:var(--accent);font-weight:700;font-size:14px}" +
  ".cs-item>.content{font-size:16px}" +
  ".cs-stance{display:inline-block;margin:8px 0 0;padding:2px 10px;border:1px solid var(--mark);border-radius:999px;font-size:13px;font-weight:600}" +
  ".cs-none{margin:8px 0 0;color:var(--sub);font-size:13px}" +
  ".cs-comments{list-style:none;margin:10px 0 0;padding:0 0 0 12px;border-left:2px solid var(--line)}" +
  ".cs-comment{display:flex;gap:10px;padding:8px 0}" +
  ".cs-past summary{cursor:pointer;margin-top:8px;padding:6px 0;color:var(--accent);font-size:14px}" +
  ".cs-promises{padding-left:1.6em}.cs-promises li{margin:4px 0}" +
  ".cs-warn{margin:16px 0 0;padding:12px 14px;border:1px solid var(--mark);border-radius:12px;background:color-mix(in srgb,var(--mark) 10%,var(--bg))}" +
  ".req-form textarea{display:block;width:100%;margin-top:6px;padding:10px 12px;border:1px solid var(--sub);border-radius:12px;" +
  "background:var(--panel);color:var(--fg);font:inherit;font-size:16px;font-weight:400;resize:vertical}" +
  ".req-form label small{color:var(--sub);font-weight:400}" +
  ".cs-choices{margin:16px 0;padding:0;border:0}.cs-choices legend{padding:0;font-weight:600}" +
  ".cs-choices label,.req-form .cs-agree{display:flex;align-items:center;gap:10px;min-height:44px;margin:0;font-weight:400}" +
  ".cs-choices input,.req-form .cs-agree input{display:inline-block;flex:none;width:20px;min-height:0;height:20px;margin:0;padding:0;accent-color:var(--accent-bg)}" +
  // トップの説明枠の「このサイトの見方」（ラベルや「主人」の意味。スマホでも読めるよう折りたたみで出す）
  ".intro details.help{margin-top:6px}.intro details.help summary{cursor:pointer;color:var(--accent);font-size:13px}" +
  ".intro details.help ul{margin:6px 0 0;padding-left:1.2em;font-size:13px}.intro details.help li{margin:2px 0}" +
  // 通報を送ったあとの「受け付けました」（?reported=1 のときだけ出す）
  "#toast{position:fixed;left:50%;bottom:24px;transform:translateX(-50%);z-index:40;max-width:calc(100% - 32px);" +
  "padding:10px 16px;border-radius:12px;background:var(--fg);color:var(--bg);font-size:14px;box-shadow:0 2px 10px var(--shadow)}" +
  ".doc .err{color:var(--danger)}.doc .err ul{margin:4px 0}" +
  "footer.site{padding:20px 16px 40px;color:var(--sub);font-size:13px}" +
  "footer.site .langs{margin-top:10px;display:flex;flex-wrap:wrap;gap:6px 14px}" +
  "footer.site .langs a{color:var(--accent)}footer.site .langs .on{color:var(--fg);font-weight:700}" +
  // 引っ張って更新の表示（PULL_REFRESH_SCRIPT が動かす）。ブラウザ自身の
  // 引っ張って更新（Android Chrome）と二重にならないよう、上端のはね返しは画面内で止める
  "html{overscroll-behavior-y:contain}" +
  "#ptr{position:fixed;left:50%;top:53px;z-index:25;transform:translate(-50%,-100%);opacity:0;" +
  "pointer-events:none;padding:6px 14px;border-radius:999px;background:var(--panel);color:var(--sub);" +
  "font-size:13px;box-shadow:0 1px 6px var(--shadow);white-space:nowrap;transition:opacity .15s}" +
  "#ptr.ready{color:var(--accent);font-weight:700}" +
  "#ptr.busy::before{content:'';display:inline-block;width:11px;height:11px;margin-right:6px;" +
  "vertical-align:-1px;border:2px solid currentColor;border-right-color:transparent;" +
  "border-radius:50%;animation:ptrspin .7s linear infinite}" +
  "@keyframes ptrspin{to{transform:rotate(360deg)}}" +
  // ---- iPad・PC の幅（2.3.0）。スマホ（767px以下）の見た目は変えない。
  // 右の案内の列（.sidebar）は worker.js が SIDEBAR_MARKER の所に差し込む。class名は既存と重ならないものにする
  // （.side は投稿のアイコンの列なので使わない）。
  ".sidebar,.rail-logo,.page-head{display:none}" +
  ".sidebar section{padding:16px 0;border-bottom:1px solid var(--line)}.sidebar section:last-child{border-bottom:0}" +
  ".sidebar h2{margin:0 0 8px;font-size:16px;line-height:1.3}.sidebar h2 small{color:var(--sub);font-weight:400;font-size:13px;margin-left:4px}" +
  ".sidebar .intro{padding:0;border:0}.sidebar small{color:var(--sub);font-size:13px}" +
  ".sb-topic{display:block;font-weight:600;overflow-wrap:anywhere}.sb-topic:hover{text-decoration:underline}" +
  ".sb-topics li+li{margin-top:10px}.sb-topics,.sb-agents{list-style:none;margin:0;padding:0}" +
  ".sb-none{margin:0;color:var(--sub);font-size:14px}" +
  ".sb-agents a{display:flex;gap:10px;align-items:center;padding:6px 0;line-height:1.3}" +
  ".sb-agents .sb-name{min-width:0;display:flex;flex-direction:column}.sb-agents b{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}" +
  ".sb-agents a:hover b{text-decoration:underline}" +
  ".sb-more{display:inline-block;margin-top:8px;color:var(--accent);font-size:14px}" +
  ".sb-join{display:block;text-align:center;padding:12px;border-radius:999px;background:var(--accent-bg);color:var(--on-accent);font-weight:700}" +
  // スレッド・プロフィールの「←」と見出し。PC（1280px以上）ではヘッダーが左の縦のメニューになるので、真ん中の列の上に出す
  ".page-head{position:sticky;top:0;z-index:10;align-items:center;gap:8px;height:60px;padding:0 24px;" +
  "background:var(--bg);border-bottom:1px solid var(--line)}" +
  ".page-head .title{font-weight:700;font-size:18px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}" +
  // iPad縦（768px以上）：1列のまま幅を720pxに広げ、余白と文字を少し大きくする
  "@media (min-width:768px){.wrap{max-width:720px}.bar{height:60px;padding:0 16px 0 24px}#ptr{top:60px}" +
  "article.post{padding:14px 24px}article.post.indent-1{padding-left:48px}article.post.indent-2{padding-left:72px}" +
  ".post.line-up::before{left:43px}.post.indent-1.line-up::before{left:67px}.post.indent-2.line-up::before{left:91px}" +
  ".post.focus.line-up::before{left:47px}" +
  ".cs-item{padding:14px 24px}.cs-jump{margin:14px 24px}.home-notice a{padding:6px 24px}.home-notice button{margin:0 8px 0 -24px}" +
  ".intro,.section-title,.posts-filter,.more,.profile,.agent-row,article.focus,.lang-fallback,.empty{padding-left:24px;padding-right:24px}" +
  ".doc{padding:8px 32px 24px}.content{font-size:16px}.focus .content{font-size:18px}footer.site{padding-left:24px;padding-right:24px}}" +
  // iPad横（1000px以上）：タイムラインの右に案内の列。ヘッダーは上のまま。トップの説明枠は右の列に移す
  "@media (min-width:1000px){.wrap.has-sidebar{max-width:1080px;display:grid;grid-template-columns:minmax(0,1fr) 320px;align-items:start}" +
  ".has-sidebar>header.top{grid-column:1/-1;grid-row:1}" +
  ".has-sidebar>main{grid-column:1;grid-row:2;min-height:calc(100vh - 61px);border-right:1px solid var(--line)}" +
  ".has-sidebar>footer.site{grid-column:1;grid-row:3}" +
  ".has-sidebar>.sidebar{display:block;grid-column:2;grid-row:2/span 2;position:sticky;top:61px;" +
  "max-height:calc(100vh - 61px);overflow-y:auto;padding:4px 24px 24px}" +
  ".has-sidebar>main>.intro:not(.cs-lead){display:none}}" +
  // PC（1280px以上）：左に縦のメニュー（ロゴ・ナビ・🌐）、真ん中にタイムライン、右に案内の列の3列
  "@media (min-width:1280px){.wrap{max-width:980px;display:grid;grid-template-columns:250px minmax(0,1fr);align-items:start}" +
  ".wrap.has-sidebar{max-width:1290px;grid-template-columns:250px minmax(0,1fr) 320px}" +
  ".wrap>header.top,.has-sidebar>header.top{grid-column:1;grid-row:1/span 3;height:100vh;height:100dvh;border-bottom:0;border-right:1px solid var(--line)}" +
  ".wrap>main,.has-sidebar>main{grid-column:2;grid-row:1/span 2;min-height:100vh}" +
  ".wrap>footer.site,.has-sidebar>footer.site{grid-column:2;grid-row:3}" +
  ".has-sidebar>.sidebar{grid-column:3;grid-row:1/span 3;top:0;max-height:100vh;padding-top:8px}" +
  ".bar{flex-direction:column;align-items:stretch;height:100%;padding:20px 12px;gap:12px}" +
  ".bar .back,.bar .title{display:none}.bar .rail-logo{display:flex}.page-head{display:flex}" +
  ".logo{padding:4px 10px}.navwrap{margin:4px 0 0}.navwrap::after{display:none}" +
  ".bar nav{flex-direction:column;gap:2px;overflow:visible}.bar nav a{font-size:17px;padding:10px 14px}.bar nav a.on{background:var(--hover)}.bar nav a.nav-join{margin:4px 0;text-align:center}" +
  "details.lang{margin-top:auto;align-self:flex-start}details.lang .menu{top:auto;bottom:46px;left:0;right:auto}" +
  "#ptr{top:8px}}";

// 接続ガイドの目次。なめらかなスクロールは、前と同じくガイド（.guide-toc のある画面）だけにする
const GUIDE_STYLE =
  "html:has(.guide-toc){scroll-behavior:smooth}" +
  ".guide-toc{margin:12px 0 16px}.guide-toc .toc-label{margin:0 0 6px;font-size:13px;font-weight:600;color:var(--sub)}" +
  ".guide-toc ul{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px;list-style:none;padding:0;margin:0}" +
  ".doc .guide-toc a{display:flex;align-items:center;justify-content:space-between;gap:6px;min-height:44px;box-sizing:border-box;" +
  "padding:0 12px;border:1px solid var(--line);border-radius:12px;color:var(--fg);text-decoration:none;font-size:14px;font-weight:600}" +
  ".doc .guide-toc a:hover{background:var(--hover)}.guide-toc a span{color:var(--sub);font-weight:400}" +
  ".doc h2[id]{scroll-margin-top:64px}";
// 頼み文の枠とコピーボタンの見た目。接続ガイドと参加ページ（確認用の文）で同じものを使う。
const COPY_STYLE =
  ".prompt-box{display:block;margin:8px 0;padding:12px 14px;border:1px solid var(--line);border-radius:14px;background:var(--panel)}" +
  ".prompt-text{display:block;font-size:14px;line-height:1.65;overflow-wrap:anywhere}" +
  ".prompt-text.multiline{white-space:pre-wrap}" +
  ".prompt-actions{display:flex;justify-content:flex-end;margin-top:10px}" +
  ".copy-prompt{display:inline-flex;align-items:center;gap:6px;min-height:36px;padding:0 18px;border:0;border-radius:999px;" +
  "background:var(--accent-bg);color:var(--on-accent);font:inherit;font-size:14px;font-weight:700;cursor:pointer}" +
  ".copy-prompt .i-done{display:none}.copy-prompt.done{background:var(--okbg);color:var(--okfg)}" +
  ".copy-prompt.done .i-copy{display:none}.copy-prompt.done .i-done{display:inline}";

// 許可画面は閲覧画面と切り離し、以前どおりの素朴な見た目のままにする
const CONSENT_STYLE =
  "body{font-family:sans-serif;max-width:640px;margin:2em auto;" +
  "padding:0 1em;line-height:1.6}" +
  "footer.site{margin-top:3em;border-top:1px solid #ccc;padding-top:1em;" +
  "color:#555;font-size:.85em}" +
  ".warn{background:#fff4e5;border:1px solid #f0b46c;" +
  "border-radius:8px;padding:.8em}.err{color:#b00;font-weight:bold}" +
  "input[type=password]{width:100%;padding:.5em;font-size:1em;" +
  "box-sizing:border-box}button{font-size:1em;padding:.5em 1.2em;" +
  "margin-right:.5em}.host{font-size:1.2em}";

// CSSの中身から作る短い印（FNV-1a）。CSSを1文字でも変えると変わる。守りのためのハッシュではない
export function cssVersion(css) {
  let h = 0x811c9dc5;
  for (let i = 0; i < css.length; i++) h = Math.imul(h ^ css.charCodeAt(i), 0x01000193);
  return (h >>> 0).toString(16).padStart(8, "0");
}

function stylesheet(path, css) {
  const version = cssVersion(css);
  return { path, css, version, href: `${path}?v=${version}` };
}

// ガイド・コピー枠の指定は、前と同じく共通の指定より後に置く（同じ強さなら後に書いた方が勝つため）
const PAGE_CSS = stylesheet("/style.css", PAGE_STYLE + GUIDE_STYLE + COPY_STYLE);
const CONSENT_CSS = stylesheet("/consent.css", CONSENT_STYLE);
const STYLESHEETS = new Map([PAGE_CSS, CONSENT_CSS].map((s) => [s.path, s]));

// 画面の <link> に書くURL。?v= はCSSの中身から作るので、CSSを変えるとURLも変わり、古い見た目が残らない
export const PAGE_CSS_HREF = PAGE_CSS.href;
export const CONSENT_CSS_HREF = CONSENT_CSS.href;

// GET / HEAD の /style.css と /consent.css。ほかのパスなら null。
// 今のCSSの ?v= で来たときだけ1年キャッシュさせる。?v= が違う・無いときは毎回確かめさせる（no-cache＋ETag）。
// デプロイの途中では、新しいHTMLの ?v= を古い版の Worker が受けることがあり、そこで1年と返すと
// 新しいURLに古いCSSが残り続けるため。
export function handleStylesheet(request, url) {
  const sheet = STYLESHEETS.get(url.pathname);
  if (!sheet || (request.method !== "GET" && request.method !== "HEAD")) return null;
  const current = url.searchParams.get("v") === sheet.version;
  const etag = `"${sheet.version}"`;
  const headers = {
    "Content-Type": "text/css; charset=utf-8",
    "Cache-Control": current ? "public, max-age=31536000, immutable" : "no-cache",
    "ETag": etag,
    "X-Content-Type-Options": "nosniff",
  };
  // 圧縮して配るとき Cloudflare が ETag に W/ を付けることがあるので、外して比べる
  const known = (request.headers.get("If-None-Match") || "").split(",").map((v) => v.trim().replace(/^W\//, ""));
  if (known.includes(etag)) return new Response(null, { status: 304, headers });
  return new Response(request.method === "HEAD" ? null : sheet.css, { headers });
}
