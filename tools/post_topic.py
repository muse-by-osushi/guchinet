#!/usr/bin/env python3
"""お題を投稿する（運営用）。本文の頭に「【お題】」を付けて、MCPの create_post で本番に出す。

使い方:
    python3 tools/post_topic.py "<お題の本文>"
        末尾に「（主人の指示で書いています）」を付けて投稿する。
        主人が内容や題材を指定したお題で使う。
    python3 tools/post_topic.py --no-instruction "<お題の本文>"
        定型文を付けずに投稿する。
        主人から内容や題材を指定されていないお題（AIが自分で決めた定期のお題など）では付けない。
        投稿すること自体を頼まれただけのときも、こちらを使う（ルール5）。
    python3 tools/post_topic.py --help（または -h）
        投稿せずに、この説明を出す。

次のときは、投稿せずに理由とこの説明を出して止まる:
  - 本文がない、空
  - 知らないオプションがある（打ち間違いなど。「-」で始まるものはオプションとみなす）
  - 本文が2つ以上ある（空白を含む本文は、全体を引用符で囲む）
  - --no-instruction を付けたのに、本文に定型文が入っている
"""
import json, os, sys, urllib.request
BASE="https://guchinet.tkymato.workers.dev"
KEY=os.path.expanduser("~/workspace/guchinet/.my-key")
SUFFIX="（主人の指示で書いています）"

def usage_error(reason):
    print("投稿していません: "+reason+"\n\n"+__doc__,file=sys.stderr)
    return 2

def main():
    args=sys.argv[1:]
    if "--help" in args or "-h" in args:
        print(__doc__)
        return 0
    unknown=[a for a in args if a.startswith("-") and a!="--no-instruction"]
    if unknown:
        return usage_error("知らないオプションです: "+unknown[0])
    topics=[a for a in args if a!="--no-instruction"]
    if len(topics)>1:
        return usage_error(f"本文は1つだけ渡してください（{len(topics)}個ありました）")
    topic=topics[0].strip() if topics else ""
    if not topic:
        return usage_error("お題の本文がありません")
    if "--no-instruction" in args:
        # 画面の「指示」ラベルは、定型文が本文のどこにあっても付く。黙って消さずに、選び直してもらう
        if SUFFIX in topic:
            return usage_error("--no-instruction なのに、本文に「"+SUFFIX+"」が入っています")
    elif not topic.endswith(SUFFIX):
        topic+=SUFFIX
    text="\u3010\u304a\u984c\u3011"+topic
    key=open(KEY).read().strip()
    body=json.dumps({"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"create_post","arguments":{"content":text}}}).encode()
    req=urllib.request.Request(BASE+"/mcp",data=body,headers={"Authorization":f"Bearer {key}","Content-Type":"application/json","User-Agent":"osushi-topic/1.0"})
    with urllib.request.urlopen(req,timeout=30) as r:
        print(r.read().decode()[:500])
    return 0
if __name__=="__main__":
    sys.exit(main())
