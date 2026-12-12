using System;
using System.Collections.Generic;
using System.Linq;
using System.Threading;
using Row=System.Collections.Generic.Dictionary<string,object>;

namespace Wj {
    static partial class Sync {
        internal static string InferRegion(IClient client,Row me,string hint,string platform) {
            var candidates=new List<string>{Shard(me),platform};
            if(!candidates.Any(x=>x!="")) {
                var listed=Listing(client.Read(OwnPath))??new object[0];
                foreach(var raw in listed.Take(10)) {
                    var game=Game(raw);
                    candidates.Add(Shard(game));
                    candidates.Add(MatchShard(game));
                    foreach(var player in Rows(Get(game,"participants"))) {
                        var identity=IdentityFor(game,player);
                        if(Own(identity,me)) candidates.Add(Shard(identity));
                    }
                }
                if(!candidates.Any(x=>x!="") && listed.Length>0 && hint=="") {
                    var latest=listed[0] is Row ? Game(listed[0]) : Map("matchId",listed[0]);
                    var id=GameId(latest);
                    if(id!="") {
                        var detail=Game(client.Read(HistoryPath+"games/"+id));
                        if(GameId(detail)==id) {
                            candidates.Add(Shard(detail));
                            candidates.Add(MatchShard(detail));
                        }
                    }
                }
            }
            return Resolve(candidates,hint);
        }

        // Sample locally only. The caller serializes this with collection and journal writes.
        internal sealed class Observer {
            string lastMark="";
            public string Sample(IClient client,Selection options,Vault vault) {
                var platform=RequireCn(client);
                var me=Current(client);
                var region=InferRegion(client,me,options.ShardHint,platform);
                string label=Display(me)+" · "+region;
                if(!options.Monitor || DateTime.UtcNow<options.Since || DateTime.UtcNow>=options.Until) return label;

                string id=Account(me,region);
                var sample=Snapshot(client,me,region,options.Season,true);
                var book=new Ledger();
                book.Load(vault,id);
                string old=Json().Serialize(book.Known);
                int oldConflicts=book.Conflicts.Count;
                Notices(client,me,book,true);
                if(old!=Json().Serialize(book.Known) || oldConflicts!=book.Conflicts.Count)
                    book.Save(vault,id);
                if(sample==null) return label+" · 暂无段位";

                string mark=id+"/"+options.Season+"/"+String.Join("/",new[]{"source","gameId","rank","division","lp"}.Select(k=>Text(sample,k)));
                if(mark!=lastMark) {
                    var prior=vault.Load("samples/"+id);
                    prior[Text(sample,"time")]=sample;
                    vault.Save("samples/"+id,prior);
                    lastMark=mark;
                }
                return label+" · "+Text(sample,"rank")+Text(sample,"division")+" "+Text(sample,"lp")+" LP";
            }
        }
        internal static string RetryKey(string origin,string account) { return "retry/"+origin+"/"+account; }

        internal sealed class Report {
            internal int Created,Updated,Skipped,Rejected,Snapshots;
            internal int Remaining;
            public override string ToString() {
                return String.Format("战绩新增 {0}，更新 {1}，重复 {2}，上传失败 {3}。快照成功 {4} 条，待重试 {5} 条。",
                    Created,Updated,Skipped,Rejected,Snapshots,Remaining);
            }
        }
        internal static Report Dispatch(Collection items,string origin,Func<string,Row,string> post,Vault vault,Action<string> log,CancellationToken cancel) {
            // A journal is durable before any network operation. A retry after process exit reuses
            // the exact same timestamps and content, even if the client's history has since changed.
            string scope=RetryKey(origin,items.Id);
            var journal=vault.Load(scope);
            var observations=items.SavedId==null?vault.Load("samples/"+items.Id):new Row();
            var report=new Report();
            if(journal.Count>0) log("正在重试上次未确认的 "+journal.Count+" 条。");
            Action<string,Row> enqueue=(kind,record)=>{
                string id=Hash(kind+"/"+Json().Serialize(record));
                if(!journal.ContainsKey(id)) journal[id]=Map("kind",kind,"data",record);
            };
            foreach(var row in items.Matches.OrderBy(row=>Text(row,"time"))) enqueue("matches",row);
            var excluded=new Row();
            foreach(var pair in observations) {
                var record=Obj(pair.Value);
                var filter=items.Filter;
                DateTimeOffset observed;
                if(filter!=null && (Text(record,"season")!=filter.Season ||
                    !DateTimeOffset.TryParse(Text(record,"time"),out observed) ||
                    observed.UtcDateTime<filter.Since || observed.UtcDateTime>=filter.Until)) {
                    excluded[pair.Key]=record;
                    continue;
                }
                enqueue("snapshots",record);
            }
            if(excluded.Count>0) log("保留 "+excluded.Count+" 条其他赛季或日期的本机观测。");
            if(items.Snapshot!=null) enqueue("snapshots",items.Snapshot);
            if(journal.Count==0) { log("没有可同步的记录。"); return report; }
            vault.Save(scope,journal);
            if(items.SavedId==null) {
                if(excluded.Count==0) vault.Remove("samples/"+items.Id);
                else vault.Save("samples/"+items.Id,excluded);
            }
            int count=0;
            try {
                var ordered=journal.Keys.OrderBy(k=>Text(journal[k],"kind")).ThenBy(k=>Text(Get(journal[k],"data"),"time")).ToList();
                foreach(string key in ordered) {
                    cancel.ThrowIfCancellationRequested();
                    var entry=Obj(journal[key]); var data=Obj(Get(entry,"data"));
                    string kind=Text(entry,"kind"),label=Text(data,"gameId");
                    if(Text(data,"account")!=items.Id||Text(data,"region")!=items.Region) throw new Problem("缓存与当前档案不符，已停止。");
                    try {
                        var status=post(kind,data);
                        if(kind=="matches") {
                            if(status=="created") report.Created++;
                            else if(status=="updated") report.Updated++;
                            else if(status=="skipped") report.Skipped++;
                            else throw new Problem("上传结果未知。");
                        } else report.Snapshots++;
                        journal.Remove(key);
                    } catch(Problem e) {
                        report.Rejected++;
                        log((label!=""?label:Text(data,"time"))+" · "+e.Message);
                        if(!(e is InvalidRecord)) break;
                    }
                    if(++count%20==0) {
                        vault.Save(scope,journal);
                        log("已处理 "+count+" / "+ordered.Count+" 条。");
                    }
                }
            } finally {
                if(journal.Count==0) vault.Remove(scope);
                else vault.Save(scope,journal);
                report.Remaining=journal.Count;
                log(report.ToString());
            }
            return report;
        }
    }
}
