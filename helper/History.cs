using System;
using System.IO;
using System.Text;
using System.Linq;
using System.Collections.Generic;
using System.Text.RegularExpressions;
using System.Threading;
using Row=System.Collections.Generic.Dictionary<string,object>;

namespace Wj {
    static partial class Sync {
        const string Me="/lol-summoner/v1/current-summoner";
        const string HistoryPath="/lol-match-history/v1/";
        const string OwnPath=HistoryPath+"products/lol/current-summoner/matches";
        const string Flow="/lol-gameflow/v1/session";
        const string Ranked="/lol-ranked/v1/";
        internal static Row Current(IClient c) {
            var me=Obj(c.Read(Me));
            if(Identity(me)=="") throw new Problem("当前召唤师尚未就绪。待大厅显示游戏名后再试。");
            return me;
        }
        static void Check(IClient c,Row me) {
            var now=Current(c);
            if(Identity(now)!=Identity(me)||!Own(now,me)||Shard(me)!=""&&Shard(now)!=Shard(me))
                throw new Problem("采集时登录身份或大区改变，已停止。");
        }
        internal static string RequireCn(IClient c) {
            var env=Obj(c.Read("/riotclient/region-locale"));
            string value=Text(env,"region").ToUpperInvariant();
            if(value!="TENCENT" && value!="CN" && Shard(env)=="") throw new Problem("未能确认国服客户端。请等待登录完成。");
            return Shard(env);
        }
        internal static List<Row> History(IClient c,Row me,int limit,Action<string> log,CancellationToken cancel) {
            var seen=new Dictionary<string,Row>();
            var missing=new List<Row>();
            var keys=new HashSet<string>();
            Action<object> add=value=>{
                var game=Game(value);
                string id=GameId(game);
                if(id!="" && seen.ContainsKey(id)) ResolveOptionalRegion(game,seen[id]);
                if(id!="" && (!seen.ContainsKey(id)||Rows(Get(seen[id],"participants")).Count()<Rows(Get(game,"participants")).Count())) seen[id]=game;
                else if(id=="" && game.Count>0&& keys.Add(Hash(Json().Serialize(game)))) missing.Add(game);
            };
            var basic=Listing(c.Read(OwnPath));
            foreach(var row in basic??new object[0]) add(row);
            var paths=new[]{OwnPath,HistoryPath+"products/lol/"+Text(me,"puuid")+"/matches",HistoryPath+"current-summoner/match-history"};
            string selected=null;
            var pagedIds=new HashSet<string>();
            int start=0;
            for(int page=1;page<=limit;page++) {
                cancel.ThrowIfCancellationRequested();
                object[] batch=null;
                foreach(string path in selected==null?paths:new[]{selected}) {
                    var list=Listing(c.Read(path+"?begIndex="+start+"&endIndex="+(start+20)));
                    if(list==null) continue;
                    if(list.Length==0&&selected==null) { batch=list; continue; }
                    selected=path; batch=list; break;
                }
                if(batch==null) {
                    if(basic==null&&page==1) throw new Problem("战绩列表不可用。请确认客户端战绩页正常，稍后重试。");
                    log("分页请求失败，继续已取得的记录。");
                    break;
                }
                if(batch.Length==0) { log("客户端返回空页。"); break; }
                int before=pagedIds.Count;
                foreach(var entry in batch) {
                    var game=Game(entry);
                    string identifier=GameId(game);
                    pagedIds.Add(identifier!=""?identifier:Hash(Json().Serialize(entry)));
                    add(entry);
                }
                if(page>1 && before==pagedIds.Count) { log("客户端重复返回同一页，已停止翻页。"); break; }
                start+=batch.Length;
                log("第 "+page+" 页，已见 "+(seen.Count+missing.Count)+" 场各队列战绩。");
                if(page==limit) log("达到设置的分页上限，可能还有更早的战绩。");
            }
            Check(c,me);
            return seen.Values.Concat(missing).ToList();
        }
        static void ResolveOptionalRegion(Row a,Row b) {
            var platform=new[]{Shard(a),Shard(b),MatchShard(a),MatchShard(b)};
            if(platform.Any(x=>x!="")) Resolve(platform,"");
        }
        static Row FullGame(IClient c,Row g) {
            string id=GameId(g);
            bool detailed=Rows(Get(g,"participants")).Count()==10 && Rows(Get(g,"participants")).All(x=>
                Get(Stats(x),"totalDamageDealtToChampions") is int && Get(Stats(x),"goldEarned") is int &&
                Get(Stats(x),"kills") is int && Get(Stats(x),"win") is bool && HasPlayer(IdentityFor(g,x)));
            if(id==""||detailed&&Solo(g)) return g;
            var detail=Game(c.Read(HistoryPath+"games/"+id));
            if(detail.Count==0) return g;
            if(GameId(detail)!=id || (One(detail,"queueId","queueType")!=""&&!Solo(detail)) ||
                Shard(g)!="" && Shard(detail)!="" && Shard(g)!=Shard(detail)) throw new Problem("列表与详情的对局、队列或大区不一致");
            ResolveOptionalRegion(g,detail);
            if(MatchShard(g)!="" && MatchShard(detail)=="") detail["matchId"]=MatchShard(g)+"_"+id;
            var brief=Rows(Get(g,"participants")).ToList();
            var detailedSeats=Rows(Get(detail,"participants")).ToList();
            if(brief.Count>detailedSeats.Count) return g;
            foreach(var p in detailedSeats) {
                // Preserve attribution only on a unique seat with the same team and champion.
                var linked=brief.Where(r=>new[]{"participantId","teamId","championId"}.All(k=>One(p,k)!=""&&One(r,k)==One(p,k))).ToList();
                if(linked.Count!=1) continue;
                Row a=IdentityFor(detail,p),b=IdentityFor(g,linked[0]);
                if(HasPlayer(a)&&HasPlayer(b) &&
                    (Identity(a)!=""&&Identity(b)!=""&&Identity(a)!=Identity(b) ||
                    One(a,"summonerId")!=""&&One(b,"summonerId")!=""&&One(a,"summonerId")!=One(b,"summonerId")))
                    throw new Problem("列表与详情中的席位身份冲突");
                foreach(var k in new[]{"puuid","summonerId"}) if(One(a,k)=="" && One(b,k)!="") p[k]=b[k];
            }
            foreach(string k in new[]{"queueId","queueType","gameCreation","gameStartTimestamp","gameCreationDate","gameVersion","gameDuration","platformId"})
                if(One(detail,k)=="" && One(g,k)!="") detail[k]=g[k];
            return detail;
        }
        internal static void Notices(IClient c,Row me,Ledger ledger,bool currentOnly) {
            foreach(string path in currentOnly?new[]{"current-lp-change-notification"}:new[]{"current-lp-change-notification","notifications","eos-notifications"}) {
                object body=c.Read(Ranked+path);
                bool direct=path=="current-lp-change-notification";
                var values=Rows(body).Concat(Rows(Get(body,"leagueNotifications"))).Concat(Rows(Get(body,"notifications")));
                if(body is Row) values=values.Concat(new[]{Obj(body)});
                foreach(var n in values) {
                    bool scoped=direct && Object.ReferenceEquals(n,body) && Get(n,"participantId")==null;
                    ledger.Add(GameId(n),Settlement(n,me,scoped,"LCU "+path));
                }
            }
            Check(c,me);
        }
        static string PhaseKey(Row session) {
            Row data=Obj(Get(session,"gameData"));
            var q=Get(data,"queueId")??Get(Get(data,"queue"),"id")??Get(session,"queueId");
            string id=GameId(data);
            if(id=="" || !IsSolo(Convert.ToString(q))) return "";
            switch(Text(session,"phase")) {
                case "ChampSelect":case "GameStart":return "赛前/"+id;
                case "InProgress":return "进行中/"+id;
                case "PreEndOfGame":case "WaitingForStats":case "EndOfGame":return "赛后/"+id;
            }
            return "";
        }
        internal static Row Snapshot(IClient c,Row me,string region,string season,bool watch) {
            string begin=watch?PhaseKey(Obj(c.Read(Flow))):"";
            var rank=CurrentRank(c.Read(Ranked+"current-ranked-stats"),me);
            if(rank==null) rank=CurrentRank(c.Read(Ranked+"ranked-stats/"+Text(me,"puuid")),me);
            DateTime time=DateTime.UtcNow;
            if(rank==null) return null;
            string end=watch?PhaseKey(Obj(c.Read(Flow))):"";
            Check(c,me);
            bool linked=begin!="" && begin==end;
            var item=Map("account",Account(me,region),"region",region,"displayName",Display(me),"season",season,"time",Stamp(time),
                "source",linked?"LCU "+begin.Split('/')[0]+"段位观测":"LCU 当前段位观测",
                "gameId",linked?begin.Split('/')[1]:null);
            foreach(var kv in rank) item[kv.Key]=kv.Value;
            return item;
        }
        internal class Selection {
            internal string ShardHint="",Season;
            internal DateTime Since;
            internal DateTime Until=DateTime.MaxValue;
            internal int PageLimit=10;
            internal bool LocalEvidence=true;
            internal bool Monitor=true;
        }
        internal sealed class Collection {
            internal Row Player;
            internal string Region;
            internal List<Row> Matches=new List<Row>();
            internal Row Snapshot;
            internal Selection Filter;
            internal int Rejected,Other,Outside;
            internal string SavedId=null;
            internal string Id { get { return SavedId??Account(Player,Region); } }
        }
        internal static Collection Collect(IClient c,Selection config,Vault vault,Action<string> log,CancellationToken cancel) {
            string clientRegion=RequireCn(c);
            Row me=Current(c);
            var listed=History(c,me,config.PageLimit,log,cancel);
            var details=new List<Row>();
            var result=new Collection { Player=me,Filter=config };
            foreach(var row in listed) {
                cancel.ThrowIfCancellationRequested();
                if(One(row,"queueId","queueType")!="" && !Solo(row)) { result.Other++; continue; }
                try {
                    var game=FullGame(c,row);
                    if(One(game,"queueId","queueType")!="" && !Solo(game)) { result.Other++; continue; }
                    var started=Created(game);
                    if(started<config.Since||started>=config.Until) { result.Outside++; continue; }
                    details.Add(game);
                } catch(Problem e) { result.Rejected++; log("未收录 "+GameId(row)+" · "+e.Message); }
            }
            Check(c,me);
            // Use the current platform from the user's own seat, then the game platform.
            var candidates=new List<string>{clientRegion,Shard(me)};
            foreach(var g in details) {
                candidates.Add(Shard(g));
                candidates.Add(MatchShard(g));
                foreach(var p in Rows(Get(g,"participants"))) {
                    var person=IdentityFor(g,p);
                    if(Own(person,me)) candidates.Add(Shard(person));
                }
            }
            if(!candidates.Any(value=>value!="")) {
                candidates.AddRange(listed.Select(Shard));
                candidates.AddRange(listed.Select(MatchShard));
            }
            result.Region=Resolve(candidates,config.ShardHint);
            log("已识别 "+Display(me)+" · "+result.Region);
            var book=new Ledger();
            book.Load(vault,result.Id);
            Notices(c,me,book,false);
            if(config.LocalEvidence && c is LocalClient) {
                log("正在核对本机留存的本人结算通知。");
                ReadLocal(((LocalClient)c).DirectoryPath,me,new HashSet<string>(details.Select(GameId)),book,log,cancel);
            }
            Check(c,me);
            foreach(var g in details) {
                try {
                    var match=Match(g,me,result.Region,config.Season,book);
                    result.Matches.Add(match);
                } catch(Problem e) { result.Rejected++; log("未收录 "+GameId(g)+" · "+e.Message); }
            }
            Check(c,me);
            if(book.Known.Count+book.Conflicts.Count>0) book.Save(vault,result.Id);
            if(book.Conflicts.Count>0) log(book.Conflicts.Count+" 场存在结算冲突，已省略相关 LP。");
            if(config.Since<=DateTime.UtcNow && DateTime.UtcNow<config.Until) result.Snapshot=Snapshot(c,me,result.Region,config.Season,false);
            Check(c,me);
            log("本次可同步 "+result.Matches.Count+" 场，明确加扣分 "+result.Matches.Count(r=>r.ContainsKey("rankSettlement"))+" 场。");
            log("未通过校验 "+result.Rejected+" 场，其他队列 "+result.Other+" 场，赛季范围外 "+result.Outside+" 场。");
            if(result.Snapshot==null) log("本次不附当前段位，仍可同步战绩。");
            return result;
        }
    }
}
