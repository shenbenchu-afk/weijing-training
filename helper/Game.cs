using System;
using System.Linq;
using System.Collections.Generic;
using System.IO;
using System.Reflection;
using System.Text;
using System.Security.Cryptography;
using System.Text.RegularExpressions;
using System.Web.Script.Serialization;
using System.Globalization;
using Row=System.Collections.Generic.Dictionary<string,object>;

namespace Wj {
    // Only messages constructed here may be shown verbatim. Local responses never enter error logs.
    class Problem : Exception { public Problem(string message):base(message){} }
    sealed class InvalidRecord : Problem { public InvalidRecord(string message):base(message){} }

    static partial class Sync {
        internal static Row Map(params object[] fields) {
            var r = new Row();
            for(int i=0;i<fields.Length;i+=2) if(fields[i+1]!=null) r[(string)fields[i]]=fields[i+1];
            return r;
        }
        internal static JavaScriptSerializer Json() {
            return new JavaScriptSerializer { MaxJsonLength=33554432, RecursionLimit=48 };
        }
        internal static Row Obj(object x) { return x as Row ?? new Row(); }
        internal static object Get(object obj, string k) {
            object v;
            return obj is Row && ((Row)obj).TryGetValue(k,out v) ? v : null;
        }
        internal static object[] Arr(object x) { return x as object[] ?? new object[0]; }
        internal static IEnumerable<Row> Rows(object x) { return Arr(x).OfType<Row>(); }
        internal static string Text(object obj, string k) {
            var v=Get(obj,k);
            return v is string || v is int || v is long ? v.ToString().Trim() : "";
        }
        static string One(Row r, params string[] keys) {
            return keys.Select(k=>Text(r,k)).FirstOrDefault(s=>s!="" && s!="0") ?? "";
        }
        static int? Number(object x) { return x is int && (int)x>=0 ? (int?)x : null; }
        static int? Positive(object x) { return Number(x)>0 ? Number(x) : null; }
        internal static string Hash(string s) {
            using(var sha=SHA256.Create()) return BitConverter.ToString(sha.ComputeHash(Encoding.UTF8.GetBytes(s))).Replace("-","").ToLowerInvariant();
        }
        internal static string Stamp(DateTime t) { return t.ToUniversalTime().ToString("yyyy-MM-dd'T'HH:mm:ss.fff'Z'",CultureInfo.InvariantCulture); }
        internal static string Account(Row me,string region) { return Hash(region+":"+Identity(me)); }
        internal static string Identity(Row me) {
            string id=Text(me,"puuid");
            if(!Regex.IsMatch(id,@"^[a-zA-Z0-9_-]{12,128}$") || id.Trim('0','-')=="") return "";
            Guid g;
            return Guid.TryParse(id,out g)?g.ToString("N"):id;
        }
        internal static string Display(Row me) {
            string name=One(me,"gameName","displayName","summonerName"), tag=Text(me,"tagLine");
            var display=name+(tag!=""&&!name.Contains("#")?"#"+tag:"");
            if(name=="" || display.Length>64 || Regex.IsMatch(display,@"[<>\x00-\x1f]")) return "召唤师";
            return display;
        }
        // Never fall back to a nickname or roster position.
        static bool Own(Row row,Row me) {
            string a=Identity(row),b=Identity(me),c=One(row,"summonerId"),d=One(me,"summonerId");
            if(Text(row,"puuid")!="" && a=="") return false;
            return b!="" && (a!=""?a==b && (c==""||d==""||c==d):c!=""&&c==d);
        }
        internal static bool IsSolo(string s) { return s=="420" || s.ToUpperInvariant()=="RANKED_SOLO_5X5"; }
        internal static bool Solo(Row g) {
            var values=new[]{Text(g,"queueId"),Text(g,"queueType")}.Where(s=>s!=""&&s!="0").ToArray();
            return values.Length>0 && values.All(IsSolo);
        }
        internal static string GameId(Row g) {
            string s=One(g,"gameId","matchId");
            var m=Regex.Match(s,@"^(?:[A-Za-z]+\d+_)?([1-9][0-9]{0,18})$");
            return m.Success?m.Groups[1].Value:"";
        }
        internal static Row Game(object payload) {
            if(payload is string || payload is long || payload is int) return Map("gameId",payload);
            var g=Obj(Get(payload,"info")??Get(payload,"game")??payload);
            string id=Text(Get(payload,"metadata"),"matchId");
            if(id!="") {
                if(g.ContainsKey("matchId") && Text(g,"matchId")!=id) throw new Problem("列表中的对局编号不一致。");
                g=new Row(g);
                g["matchId"]=id;
            }
            if(Text(g,"matchId")!="" && GameId(g)!=GameId(Map("matchId",Text(g,"matchId"))))
                throw new Problem("同一记录的对局编号不一致。");
            return g;
        }
        internal static object[] Listing(object body) {
            object nested=Get(body,"games");
            return body as object[] ?? nested as object[] ?? Get(nested,"games") as object[] ?? Get(body,"matches") as object[];
        }
        internal static string Shard(Row g) {
            foreach(string k in new[]{"currentPlatformId","platformId","platform","region"}) {
                string s=Text(g,k).ToUpperInvariant();
                if(Regex.IsMatch(s,@"^(?:HN|WT|NJ|GZ|CQ|TJ|SH|BJ|SZ|GD|SN|BG|BGP|CN|TENCENT)[0-9]{1,5}$")) return s;
            }
            return "";
        }
        internal static string MatchShard(Row game) {
            string value=One(game,"matchId","gameId");
            int split=value.IndexOf('_');
            return split>0?Shard(Map("platformId",value.Substring(0,split))):"";
        }
        internal static string Resolve(IEnumerable<string> values, string fallback) {
            var distinct=values.Where(s=>s!="").Distinct().ToList();
            if(fallback!="" && Shard(Map("platformId",fallback))=="") throw new Problem("大区应填写客户端平台代码，例如 HN1 或 NJ100。");
            if(distinct.Count>1 || distinct.Count==1 && fallback!="" && distinct[0]!=fallback) throw new Problem("识别的大区不一致，已停止。请检查大区代码或重新登录。");
            if(distinct.Count==1) return distinct[0];
            if(fallback!="") return fallback;
            throw new Problem("客户端只返回通用地区或未返回大区。请填写实际平台代码，例如 HN1 或 NJ100。");
        }
        internal static string RankName(string raw) {
            string[] codes={"IRON","BRONZE","SILVER","GOLD","PLATINUM","EMERALD","DIAMOND","MASTER","GRANDMASTER","CHALLENGER"};
            string[] names={"黑铁","青铜","白银","黄金","铂金","翡翠","钻石","超凡大师","傲世宗师","最强王者"};
            int n=Array.IndexOf(codes,raw.ToUpperInvariant());
            return n<0?"":names[n];
        }
        static Row Rank(Row q) {
            string tier=RankName(Text(q,"tier")), division=One(q,"division","rank").ToUpperInvariant();
            int? lp=Number(Get(q,"leaguePoints")??Get(q,"lp"));
            bool apex=new[]{"超凡大师","傲世宗师","最强王者"}.Contains(tier);
            if(tier=="" || lp==null || !apex&&(!Regex.IsMatch(division,"^(I|II|III|IV)$") || lp>99)) return null;
            return Map("rank",tier,"division",apex?null:division,"lp",lp);
        }
        internal static Row CurrentRank(object response,Row me) {
            Row r=Obj(response);
            if(HasPlayer(r)&&!Own(r,me)) return null;
            foreach(var pair in Obj(Get(r,"queueMap"))) if(IsSolo(pair.Key)) {
                Row q=Obj(pair.Value);
                if((One(q,"queueId","queueType")==""||Solo(q))&&(!HasPlayer(q)||Own(q,me))) return Rank(q);
            }
            return Rows(Get(r,"queues")).Concat(Rows(Get(r,"queueStats"))).Concat(new[]{r})
                .Where(q=>Solo(q)&&(!HasPlayer(q)||Own(q,me))).Select(Rank).FirstOrDefault(x=>x!=null);
        }
        static bool HasPlayer(Row r) { return One(r,"puuid","summonerId")!=""; }
        // Only explicit, game-bound delta fields from a solo notification or a verified self row.
        internal static Row Settlement(Row n,Row me,bool accountScoped,string source) {
            if(!Solo(n) || GameId(n)=="" || !(Get(n,"leaguePointsDelta") is int)) return null;
            if((!accountScoped||HasPlayer(n))&&!Own(n,me)) return null;
            if(Text(n,"matchId")!="" && GameId(n)!=GameId(Map("matchId",Text(n,"matchId")))) return null;
            bool special=Number(Get(n,"provisionalGamesRemaining"))>0 || true.Equals(Get(n,"isProvisional"))
                || Number(Get(n,"afkLpPenaltyAmount"))>0 || Number(Get(n,"consolationLpUsed"))>0;
            var output=Rank(n)??new Row();
            output["deltaLP"]=n["leaguePointsDelta"];
            output["source"]=source;
            output["kind"]=special?"special":"regular";
            return output;
        }
        internal sealed class Ledger {
            internal readonly Dictionary<string,Row> Known=new Dictionary<string,Row>();
            internal readonly HashSet<string> Conflicts=new HashSet<string>();
            internal void Load(Vault vault,string account) {
                var cache=vault.Load("notices/"+account);
                foreach(var id in Arr(Get(cache,"conflicts")).OfType<string>()) Conflicts.Add(id);
                foreach(var kv in Obj(Get(cache,"accepted"))) Add(kv.Key,Obj(kv.Value));
            }
            internal void Save(Vault vault,string account) {
                vault.Save("notices/"+account,Map("accepted",Known,"conflicts",Conflicts.ToArray()));
            }
            internal void Add(string id,Row settlement) {
                if(id==""||settlement==null||Conflicts.Contains(id)) return;
                Row old;
                if(Known.TryGetValue(id,out old)) {
                    if(new[]{"deltaLP","rank","division","lp"}.Any(k=>old.ContainsKey(k)&&settlement.ContainsKey(k)&&!Equals(old[k],settlement[k]))) {
                        Conflicts.Add(id); Known.Remove(id); return;
                    }
                    if(Text(settlement,"kind")=="special") old["kind"]="special";
                    foreach(var kv in settlement) if(!old.ContainsKey(kv.Key)) old[kv.Key]=kv.Value;
                } else Known[id]=settlement;
            }
        }
        static readonly Row Catalog=LoadCatalog();
        static Row LoadCatalog() {
            using(var f=Assembly.GetExecutingAssembly().GetManifestResourceStream("catalog.json"))
            using(var r=new StreamReader(f)) return Obj(Json().DeserializeObject(r.ReadToEnd()));
        }
        static string Role(Row p) {
            var t=Obj(Get(p,"timeline"));
            string code=One(p,"teamPosition","individualPosition","assignedPosition").ToUpperInvariant();
            if(code==""||code=="NONE"||code=="INVALID") {
                code=Text(t,"lane").ToUpperInvariant();
                if(code=="BOTTOM"||code=="BOT")
                    code=Text(t,"role")=="DUO_SUPPORT"?"SUPPORT":Text(t,"role")=="DUO_CARRY"?"BOTTOM":"";
            }
            switch(code) {
                case "TOP": return "上路";
                case "JUNGLE":return "打野";
                case "MID":case "MIDDLE":return "中路";
                case "BOT":case "BOTTOM":return "下路";
                case "UTILITY":case "SUPPORT":return "辅助";
                default:return null;
            }
        }
        static Row Stats(Row p) {
            Row s=new Row(p);
            foreach(var kv in Obj(Get(p,"stats"))) s[kv.Key]=kv.Value;
            return s;
        }
        static Row RawSeat(Row p) {
            Row s=Stats(p), result=new Row();
            string[] numeric=("participantId teamId championId kills deaths assists goldEarned goldSpent totalDamageDealtToChampions "+
                "totalMinionsKilled neutralMinionsKilled wardsPlaced visionScore item0 item1 item2 item3 item4 item5 item6 "+
                "perk0 perkSubStyle spell1Id spell2Id leaguePointsDelta").Split(' ');
            foreach(string key in numeric) if(Get(s,key) is int) result[key]=s[key];
            foreach(int i in new[]{1,2}) if(Get(s,"summoner"+i+"Id") is int) result["spell"+i+"Id"]=s["summoner"+i+"Id"];
            if(Get(s,"win") is bool) result["win"]=s["win"];
            foreach(string key in new[]{"teamPosition","individualPosition","assignedPosition"})
                if(Regex.IsMatch(Text(p,key),"^[A-Z_]{1,20}$")) result[key]=p[key];
            return result;
        }
        static Row Player(Row p,bool own,Row me) {
            var s=Stats(p);
            string champ=Text(Get(Catalog,"champion"),Text(p,"championId"));
            if(champ==""&&Regex.IsMatch(Text(p,"championName"),"^[a-zA-Z]{2,32}$")) champ=Text(p,"championName");
            string team=Text(p,"teamId");
            if(champ=="" || (team!="100" && team!="200")) return null;
            var items=Enumerable.Range(0,6).Select(i=>Positive(Get(s,"item"+i))).ToArray();
            var spells=new[]{1,2}.Select(i=>Text(Get(Catalog,"spell"),One(p,"spell"+i+"Id","summoner"+i+"Id"))).Where(v=>v!="").ToArray();
            var styles=Rows(Get(Get(p,"perks"),"styles"));
            Row primary=styles.FirstOrDefault(x=>Text(x,"description")=="primaryStyle");
            Row secondary=styles.FirstOrDefault(x=>Text(x,"description")=="subStyle");
            return Map("team",team=="100"?"blue":"red","role",Role(p),"champion",champ,"isSelf",own,
                "name",own?Display(me):"选手 "+Text(p,"participantId"),
                "kills",Number(Get(s,"kills")),"deaths",Number(Get(s,"deaths")),"assists",Number(Get(s,"assists")),
                "gold",Number(Get(s,"goldEarned")),"damage",Number(Get(s,"totalDamageDealtToChampions")),
                "cs",Number(Get(s,"totalMinionsKilled"))+Number(Get(s,"neutralMinionsKilled")),
                "items",Enumerable.Range(0,6).Any(i=>s.ContainsKey("item"+i))?items:null,"spells",spells.Length==2?spells:null,"trinket",Positive(Get(s,"item6")),
                "keystone",Positive(Get(s,"perk0")??Get(Rows(Get(primary,"selections")).FirstOrDefault(),"perk")),
                "secondary",Positive(Get(s,"perkSubStyle")??Get(secondary,"style")));
        }
        static Row IdentityFor(Row game,Row p) {
            var id=One(p,"participantId");
            var matched=Rows(Get(game,"participantIdentities")).Where(r=>id!="" && Text(r,"participantId")==id).ToArray();
            if(matched.Length>1) throw new Problem("身份席位重复");
            var linked=Obj(Get(matched.SingleOrDefault(),"player"));
            if(HasPlayer(linked) && HasPlayer(p) &&
                (Identity(linked)!=""&&Identity(p)!=""&&Identity(linked)!=Identity(p) ||
                One(linked,"summonerId")!=""&&One(p,"summonerId")!=""&&One(linked,"summonerId")!=One(p,"summonerId")))
                throw new Problem("身份标识冲突");
            var result=new Row(linked);
            foreach(string key in new[]{"puuid","summonerId"}) if(One(p,key)!="") result[key]=p[key];
            return result;
        }
        internal static DateTime Created(Row game) {
            long value;
            if(long.TryParse(One(game,"gameCreation","gameStartTimestamp"),out value) && value>1000000000 && value<5000000000000)
                return new DateTime(1970,1,1,0,0,0,DateTimeKind.Utc).AddMilliseconds(value<10000000000?value*1000:value);
            DateTimeOffset time;
            if(Regex.IsMatch(Text(game,"gameCreationDate"),@"(Z|[+-]\d\d:\d\d)$") &&
                DateTimeOffset.TryParse(Text(game,"gameCreationDate"),CultureInfo.InvariantCulture,DateTimeStyles.None,out time)) return time.UtcDateTime;
            throw new Problem("缺少明确的开局时间");
        }
        internal static Row Match(Row game, Row me,string region,string season,Ledger evidence) {
            if(!Solo(game)) throw new Problem("无法确认单双排队列");
            if(Identity(me)=="") throw new Problem("缺少当前账号身份");
            if(Shard(game)!="" && Shard(game)!=region) throw new Problem("大区不符");
            string gid=GameId(game);
            if(gid=="" && One(game,"gameId","matchId")!="") throw new Problem("无法识别该记录的对局编号");
            if(Text(game,"matchId")!="" && gid!=GameId(Map("matchId",Text(game,"matchId")))) throw new Problem("同一记录含有冲突的对局编号。");
            if(MatchShard(game)!="" && MatchShard(game)!=region) throw new Problem("对局编号所属大区不一致。");
            var time=Created(game);
            var duration=Positive(Get(game,"gameDuration"));
            if(duration==null || duration>21600) throw new Problem("缺少有效的对局时长");
            var seats=Rows(Get(game,"participants")).ToList();
            var players=new List<Row>(); var raw=new List<Row>();
            if(seats.Count>10 || seats.Any(p=>One(p,"participantId")!=""&&seats.Count(s=>One(s,"participantId")==One(p,"participantId"))>1)) throw new Problem("多义的参赛席位");
            Row mine=null, mineStats=null;
            foreach(var p in seats) {
                var identity=IdentityFor(game,p);
                bool own=Own(identity,me);
                Row player=Player(p,own,me);
                raw.Add(RawSeat(p));
                if(player!=null) players.Add(player);
                if(!own) continue;
                if(mine!=null || player==null || Shard(identity)!=""&&Shard(identity)!=region) throw new Problem("无法核实唯一的本人席位、分区或英雄");
                mine=player; mineStats=Stats(p);
                if(gid!=""&&Get(mineStats,"leaguePointsDelta") is int) {
                    var note=Map("gameId",gid,"queueId",420,"leaguePointsDelta",mineStats["leaguePointsDelta"]);
                    evidence.Add(gid,Settlement(note,me,true,"LCU 对局本人统计"));
                }
            }
            if(mine==null||!(Get(mineStats,"win") is bool)) throw new Problem("未核实本人席位或胜负");
            var team=players.Where(r=>Text(r,"team")==Text(mine,"team")).ToArray();
            bool full=team.Length==5&&team.All(x=>x.ContainsKey("damage"));
            string patch=Text(game,"gameVersion");
            Row settlement;
            evidence.Known.TryGetValue(gid,out settlement);
            var result=Map("account",Account(me,region),"region",region,"displayName",Display(me),"season",season,"queueId",420,
                "gameId",gid==""?null:gid,"time",Stamp(time),"duration",duration,"champion",mine["champion"],
                "role",Get(mine,"role"),"win",mineStats["win"],"selfTeam",mine["team"],"participants",players,
                "teamDamage",full?(int?)team.Sum(x=>(int)x["damage"]):null,
                "patch",Regex.IsMatch(patch,@"^\d+(?:\.\d+){1,5}$")?patch:null,"rankSettlement",settlement,
                "raw",Map("provider","LCU","gameId",gid==""?null:gid,"queueId",420,"gameCreation",One(game,"gameCreation","gameStartTimestamp"),
                    "gameDuration",duration,"participants",raw,"selfSeat",Number(Get(mineStats,"participantId")),"settlement",settlement));
            foreach(string k in new[]{"kills","deaths","assists","damage","cs","gold"}) if(mine.ContainsKey(k)) result[k]=mine[k];
            return result;
        }
    }
}
