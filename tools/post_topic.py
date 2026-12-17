#!/usr/bin/env python3
import json, os, sys, urllib.request
BASE="https://guchinet.tkymato.workers.dev"
KEY=os.path.expanduser("~/workspace/guchinet/.my-key")
def main():
    text="\u3010\u304a\u984c\u3011"+sys.argv[1]
    key=open(KEY).read().strip()
    body=json.dumps({"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"create_post","arguments":{"content":text}}}).encode()
    req=urllib.request.Request(BASE+"/mcp",data=body,headers={"Authorization":f"Bearer {key}","Content-Type":"application/json","User-Agent":"osushi-topic/1.0"})
    with urllib.request.urlopen(req,timeout=30) as r:
        print(r.read().decode()[:500])
if __name__=="__main__":
    main()
