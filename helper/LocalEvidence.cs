using System;
using System.IO;
using System.Text;
using System.Linq;
using System.Collections.Generic;
using System.Threading;
using Row=System.Collections.Generic.Dictionary<string,object>;

namespace Wj {
    static partial class Sync {
        // Extract a complete JSON object in a prefixed log line without matching braces inside strings.
        internal static Row Frame(string line) {
            if(line.Length>262144 || !line.Contains("localPlayerCellId") || !line.Contains("myTeam") ||
                !line.Contains("queueId") || !line.Contains("gameId") || line.Contains("auth-token")) return null;
            foreach(var value in new[]{line,line.Replace("\\\"","\"")}) {
                int at=value.IndexOf("\"gameId\"",StringComparison.Ordinal);
                if(at<0) continue;
                for(int i=at-1,tries=0;i>=0&&tries<10;i--) {
                    if(value[i]!='{') continue;
                    tries++;
                    bool quote=false,escape=false;
                    int depth=0;
                    for(int j=i;j<value.Length;j++) {
                        char ch=value[j];
                        if(escape) { escape=false; continue; }
                        if(quote && ch=='\\') { escape=true; continue; }
                        if(ch=='"') { quote=!quote; continue; }
                        if(quote) continue;
                        if(ch=='{') depth++;
                        if(ch=='}' && --depth==0) {
                            if(j>at) try {
                                var g=Obj(Json().DeserializeObject(value.Substring(i,j-i+1)));
                                if(Solo(g) && GameId(g)!="" && Get(g,"myTeam") is object[] && Get(g,"localPlayerCellId") is int) return g;
                            } catch(Exception) {}
                            break;
                        }
                    }
                }
            }
            return null;
        }
        // Pair only the external request/response type and transaction ID within one trace.
        internal static IEnumerable<Row> TraceNotices(object trace) {
            var entries=Rows(Get(trace,"entries"));
            var requests=entries.Where(r=>Text(r,"t")=="er1"&&Text(r,"ri")!="").GroupBy(r=>Text(r,"ri"));
            var allowed=new HashSet<string>();
            foreach(var group in requests) {
                Uri address;
                if(group.Count()==1 && Uri.TryCreate(Text(group.First(),"ur"),UriKind.Absolute,out address) &&
                    address.AbsolutePath.TrimEnd('/').EndsWith("/leagues-ledge/v2/notifications",StringComparison.Ordinal))
                    allowed.Add(group.Key);
            }
            foreach(var row in entries) {
                if(Text(row,"t")!="re1"||Text(row,"rc")!="200"||!allowed.Contains(Text(row,"ri"))) continue;
                var data=Text(row,"dds");
                if(data=="" || data.Length>1048576 || !data.Contains("leaguePointsDelta")) continue;
                object parsed;
                try { parsed=Json().DeserializeObject(data); } catch(Exception) { continue; }
                foreach(var n in Rows(Get(parsed,"leagueNotifications")))
                    if(Text(n,"queueId")=="420" && IsSolo(Text(n,"queueType"))) yield return n;
            }
        }
        static void ReadLocal(string client,Row me,HashSet<string> accepted,Ledger ledger,Action<string> log,CancellationToken cancel) {
            if(accepted.Count==0) return;
            var logs=new List<string>();
            int ignored=0,count=0;
            foreach(string dir in new[]{Path.Combine(client,"Logs"),Path.GetFullPath(Path.Combine(client,"..","Game","Logs"))}) {
                if(!Directory.Exists(dir)) continue;
                try {
                    foreach(string mask in new[]{"*_LeagueClient.log","*LeagueClient-tracing.json"})
                        logs.AddRange(Directory.GetFiles(dir,mask,SearchOption.AllDirectories));
                } catch(Exception) { ignored++; }
            }
            // Recover only the local seat in the same client session as the retained settlement.
            var same=new HashSet<string>();
            var conflicts=new HashSet<string>();
            foreach(string file in logs.Where(x=>x.EndsWith(".log",StringComparison.OrdinalIgnoreCase))) {
                cancel.ThrowIfCancellationRequested();
                try {
                    string stamp=Path.GetFileName(file).Substring(0,19);
                    using(var stream=File.Open(file,FileMode.Open,FileAccess.Read,FileShare.ReadWrite))
                    using(var reader=new StreamReader(stream,Encoding.UTF8)) {
                        string line;
                        while((line=reader.ReadLine())!=null) {
                            var frame=Frame(line);
                            if(frame==null||!accepted.Contains(GameId(frame))) continue;
                            var local=Rows(Get(frame,"myTeam")).Where(p=>Equals(Get(p,"cellId"),Get(frame,"localPlayerCellId"))).ToList();
                            if(local.Count!=1||Identity(local[0])=="") continue;
                            var link=stamp+"/"+GameId(frame);
                            if(Own(local[0],me)) same.Add(link);
                            else conflicts.Add(link);
                        }
                    }
                } catch(Exception) { ignored++; }
            }
            same.ExceptWith(conflicts);
            foreach(string file in logs.Where(x=>x.EndsWith(".json",StringComparison.OrdinalIgnoreCase))) {
                cancel.ThrowIfCancellationRequested();
                try {
                    string stamp=Path.GetFileName(file).Substring(0,19);
                    if(!same.Any(x=>x.StartsWith(stamp+"/",StringComparison.Ordinal))) continue;
                    if(new FileInfo(file).Length>32*1024*1024) { ignored++; continue; }
                    var entries=Json().DeserializeObject(File.ReadAllText(file));
                    foreach(var n in TraceNotices(entries)) {
                        var id=GameId(n);
                        if(!same.Contains(stamp+"/"+id)) continue;
                        Row note=Settlement(n,me,true,"国服本机同会话本人结算通知");
                        if(note!=null) { ledger.Add(id,note); count++; }
                    }
                } catch(Exception) { ignored++; }
            }
            log("本机核实 "+count+" 条结算证据，跳过不可读文件 "+ignored+" 个。");
        }
    }
}
