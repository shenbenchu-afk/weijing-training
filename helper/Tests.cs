using System;
using System.Collections.Generic;
using System.Text;
using System.Linq;
using System.IO;
using System.Threading;
using System.Windows.Forms;
using Row=System.Collections.Generic.Dictionary<string,object>;

namespace Wj {
    static partial class Sync {
        static int count;
        static void Assert(bool ok,string label) {
            if(!ok) throw new Exception("Failed: "+label);
            count++;
        }
        static void Reject(Action action,string label) {
            try { action(); } catch(Problem) { count++; return; }
            throw new Exception("Accepted: "+label);
        }
        const string User="dummy-player-test-100";
        const string Region="HN3";
        static Row Person() { return Map("puuid",User,"gameName","测试档案","tagLine","AB","summonerId",5678); }
        static Row TestGame() {
            var game=Map("gameId",111122223333L,"queueId",420,"platformId",Region,"gameCreation",1761011223456L,
                "gameDuration",1600,"gameVersion","16.23.1.77",
                "participants",Enumerable.Range(1,10).Select(i=>Map("teamId",i<6?100:200,"participantId",i,
                    "championId",i==1?517:i,"summoner1Id",4,"summoner2Id",12,"teamPosition","MIDDLE",
                    "stats",Map("kills",2,"assists",3,"deaths",0,"totalDamageDealtToChampions",3000,
                        "item0",1056,"win",true,"goldEarned",8080,"totalMinionsKilled",130,"neutralMinionsKilled",7,
                        "token","NOT-FOR-UPLOAD","secret","NOT-FOR-UPLOAD"))).ToArray(),
                "participantIdentities",new[]{Map("participantId",1,"player",Person())});
            return Obj(Json().DeserializeObject(Json().Serialize(game)));
        }
        static Row TestNotification() {
            return Map("queueId",420,"queueType","RANKED_SOLO_5x5","gameId",111122223333L,"leaguePointsDelta",18,
                "leaguePoints",60,"rank","II","tier","DIAMOND");
        }
        sealed class Fixture:IClient {
            internal int Lookups;
            internal bool Mismatch,Changed,OtherPhase;
            int observedPhases;
            public object Read(string path) {
                if(path==Me) {
                    Lookups++;
                    if(Changed&&Lookups>1) return Map("puuid","dummy-other-player-100");
                    return Person();
                }
                if(path=="/riotclient/region-locale") return Map("region","TENCENT");
                if(path==OwnPath || path.StartsWith(OwnPath+"?")) {
                    return Map("games",Map("games",new[]{Map("gameId",111122223333L,"queueId",420),Map("gameId",777L,"queueId",440)}));
                }
                if(path==HistoryPath+"games/111122223333") {
                    var game=TestGame();
                    if(Mismatch) game["gameId"]=123;
                    return game;
                }
                if(path==Flow) return Map("gameData",Map("gameId",111122223333L,"queue",Map("id",420)),
                    "phase",OtherPhase&&observedPhases++>0?"InProgress":"ChampSelect");
                if(path==Ranked+"current-ranked-stats") return Map("queueMap",Map("RANKED_SOLO_5x5",
                    Map("tier","MASTER","leaguePoints",101)));
                if(path==Ranked+"current-lp-change-notification") return TestNotification();
                return null;
            }
        }
        static void Mappings() {
            var me=Person(); var g=TestGame();
            var normalized=Match(g,me,Region,"2025",new Ledger());
            string serialized=Json().Serialize(normalized);
            Assert(Text(normalized,"account").Length==64 && Account(me,"NJ100")!=Account(me,"HN1"),"account-scoped hash");
            Assert(!serialized.Contains("NOT-FOR-UPLOAD")&&!serialized.Contains(User)&&!serialized.ToLower().Contains("summonerid"),"raw allowlist");
            Assert(Text(normalized,"gameId")=="111122223333"&&Text(normalized,"time").EndsWith(".456Z"),"timestamps and 64-bit ID");
            Assert(Text(normalized,"champion")=="Sylas"&&Text(normalized,"role")=="中路"&&Text(normalized,"cs")=="137","champion stats");
            Assert(Text(normalized,"teamDamage")=="15000"&&Text(normalized,"deaths")=="0","complete team totals");
            Assert(!normalized.ContainsKey("rankSettlement"),"missing LP absent");
            Assert(serialized.Contains("SummonerFlash")&&serialized.Contains("SummonerTeleport"),"catalog");
            Assert(!serialized.Contains("summoner1Id"),"raw alias");
            var first=Rows(g["participants"]).First();
            Obj(first["stats"]).Remove("neutralMinionsKilled");
            Obj(first["stats"]).Remove("totalDamageDealtToChampions");
            var incomplete=Match(g,me,Region,"2025",new Ledger());
            Assert(!incomplete.ContainsKey("cs")&&!incomplete.ContainsKey("teamDamage"),"partial stats absent");
            g.Remove("gameId");
            Assert(!Match(g,me,Region,"2025",new Ledger()).ContainsKey("gameId"),"missing ID");
            g["gameId"]="bogus";
            Reject(()=>Match(g,me,Region,"2025",new Ledger()),"invalid ID");
            Reject(()=>Match(TestGame(),me,"HN1","2025",new Ledger()),"shard mismatch");
            g=TestGame();
            g["queueType"]="RANKED_FLEX_SR";
            Reject(()=>Match(g,me,Region,"2025",new Ledger()),"conflicting queue");
            g=TestGame();
            Rows(g["participants"]).First()["puuid"]="wrong-player-test-001";
            Reject(()=>Match(g,me,Region,"2025",new Ledger()),"identity conflict");
            g=TestGame();
            Rows(g["participants"]).Skip(1).First()["puuid"]=User;
            Reject(()=>Match(g,me,Region,"2025",new Ledger()),"two own seats");
            g=TestGame();g.Remove("participantIdentities");
            Reject(()=>Match(g,me,Region,"2025",new Ledger()),"identity missing");
            Assert(Identity(Map("puuid","00000000-0000-0000-0000-000000000000"))=="","zero uuid");
            Assert(Shard(Map("region","TENCENT"))=="","generic locale");
            Assert(Resolve(new[]{"NJ100"},"")=="NJ100","CN platform");
            Reject(()=>Resolve(new[]{"HN1","NJ100"},""),"ambiguous region");
            Reject(()=>Resolve(new string[0],""),"missing region");
        }
        static void RankChecks() {
            var me=Person();
            var n=TestNotification();
            var note=Settlement(n,me,true,"LCU");
            Assert(Text(note,"rank")=="钻石" && Text(note,"lp")=="60" && Text(note,"deltaLP")=="18","LP note");
            Assert(Settlement(n,me,false,"LCU")==null,"unattributed notification");
            n["puuid"]="wrong-player-test-001";
            Assert(Settlement(n,me,true,"LCU")==null,"other player note");
            n["puuid"]=User;n["leaguePointsDelta"]=0;
            Assert(Text(Settlement(n,me,false,"LCU"),"deltaLP")=="0","explicit zero delta");
            n.Remove("gameId");Assert(Settlement(n,me,true,"LCU")==null,"unbound notice");
            n=TestNotification();n["queueId"]=440;
            Assert(Settlement(n,me,true,"LCU")==null,"other queue");
            n=TestNotification();n.Remove("leaguePointsDelta");
            Assert(Settlement(n,me,true,"LCU")==null,"balance not delta");
            var book=new Ledger();book.Add("1",note);book.Add("1",Map("deltaLP",-20));
            Assert(!book.Known.ContainsKey("1")&&book.Conflicts.Contains("1"),"disagreement");
            var pre=Snapshot(new Fixture(),me,Region,"2025",true);
            Assert(Text(pre,"gameId")=="111122223333" && Text(pre,"rank")=="超凡大师" && !pre.ContainsKey("division"),"phase matched");
            var changed=Snapshot(new Fixture{OtherPhase=true},me,Region,"2025",true);
            Assert(!changed.ContainsKey("gameId")&&!changed.ContainsKey("deltaLP"),"phase changed");
            var raw=Json().Serialize(Map("gameId",123,"queueId",420,"myTeam",new[]{Map("cellId",0,"puuid",User)},"localPlayerCellId",0,"extra","}"));
            Assert(GameId(Frame("prefix "+raw+" data"))=="123","lobby frame");
            var response=Map("t","re1","rc",200,"ri",12,"dds",Json().Serialize(Map("leagueNotifications",new[]{TestNotification()})));
            Row request=Map("t","er1","ri",12,"ur","https://example.invalid/leagues-ledge/v2/notifications");
            Assert(TraceNotices(Map("entries",new[]{request,response})).Count()==1,"local route pairing");
            Assert(!TraceNotices(Map("entries",new[]{request,request,response})).Any(),"ambiguous response ignored");
        }
        static void Pipeline(Vault vault) {
            var cfg=new Selection{Since=DateTime.MinValue,Season="2025",ShardHint=Region};
            Action<string> quiet=x=>{};
            var cancel=CancellationToken.None;
            var data=Collect(new Fixture(),cfg,vault,quiet,cancel);
            var old=Collect(new Fixture(),new Selection { Since=DateTime.MinValue,Until=new DateTime(2020,2,1),ShardHint=Region,Season="2019" },vault,quiet,cancel);
            Assert(old.Matches.Count==0 && old.Outside==1 && old.Snapshot==null,"historical season excludes current rank");
            Assert(data.Matches.Count==1 && data.Other==1 && data.Rejected==0,"history paging and queue filter");
            Assert(data.Matches[0].ContainsKey("rankSettlement"),"explicit tied settlement");
            Assert(data.Snapshot!=null&&!data.Snapshot.ContainsKey("gameId"),"separate timeline");
            Assert(Collect(new Fixture{Mismatch=true},cfg,vault,quiet,cancel).Matches.Count==0,"wrong detail");
            Reject(()=>Collect(new Fixture{Changed=true},cfg,vault,quiet,cancel),"account switch");
            vault.Save("key",Map("value","simulated-only"));
            Assert(!Encoding.UTF8.GetString(File.ReadAllBytes(vault.FileFor("key"))).Contains("simulated-only"),"DPAPI at rest");
            Assert(Text(vault.Load("key"),"value")=="simulated-only","DPAPI round trip");
            var origin="https://example.invalid";
            vault.Save("samples/"+data.Id, Map("later",Map("season","next","time",Stamp(DateTime.UtcNow))));
            var report=Dispatch(data,origin,(x,y)=>{throw new Problem("unavailable");},vault,quiet,cancel);
            Assert(vault.Load("samples/"+data.Id).ContainsKey("later"),"preserve observations outside selected season");
            vault.Remove("samples/"+data.Id);
            Assert(report.Remaining==2&&report.Rejected==1,"journal after failure");
            Assert(vault.Load(RetryKey("https://other.invalid",data.Id)).Count==0,"origin-bound retry");
            vault.Save("samples/"+data.Id,Map("another",data.Snapshot));
            var retry=new Collection{Region=Region,SavedId=data.Id};
            report=Dispatch(retry,origin,(x,y)=>"skipped",vault,quiet,cancel);
            Assert(report.Skipped==1&&report.Snapshots==1&&report.Remaining==0,"retry a lost acknowledgement");
            Assert(vault.Load("samples/"+data.Id).Count==1,"retry excludes observation not yet confirmed");
            vault.Remove("samples/"+data.Id);
            var book=new Ledger();
            book.Add("1",Map("deltaLP",23));book.Add("1",Map("deltaLP",22));book.Add("2",Map("deltaLP",-17));
            book.Save(vault,data.Id);
            var restored=new Ledger();
            restored.Load(vault,data.Id);restored.Add("1",Map("deltaLP",22));
            Assert(restored.Known.Count==1 && restored.Conflicts.Contains("1"),"DPAPI settlement conflict persistence");
            vault.Remove("notices/"+data.Id);
            vault.Remove("key");
        }
        static void LocalReplay(string folder) {
            var logPath=Directory.CreateDirectory(Path.Combine(folder,"LeagueClient","Logs")).FullName;
            const string prefix="2026-01-11T03-14-57";
            var lobby=Map("gameId",111122223333L,"queueId",420,"localPlayerCellId",2,"myTeam",new[]{Map("cellId",2,"puuid",User)});
            string file=Path.Combine(logPath,prefix+"_LeagueClient.log");
            File.WriteAllText(file,"synthetic "+Json().Serialize(lobby));
            var req=Map("t","er1","ur","https://example.invalid/leagues-ledge/v2/notifications","ri",1);
            var res=Map("t","re1","rc",200,"ri",1,"dds",Json().Serialize(Map("leagueNotifications",new[]{TestNotification()})));
            string trace=Path.Combine(logPath,prefix+"_LeagueClient-tracing.json");
            File.WriteAllText(trace,Json().Serialize(Map("entries",new[]{req,res})));
            var ids=new HashSet<string>{"111122223333"};
            var book=new Ledger();
            ReadLocal(Path.Combine(folder,"LeagueClient"),Person(),ids,book,x=>{},CancellationToken.None);
            Assert(book.Known.Count==1,"offline notification bound to verified local seat");
            book=new Ledger();
            ReadLocal(Path.Combine(folder,"LeagueClient"),Map("puuid","different-identity"),ids,book,x=>{},CancellationToken.None);
            Assert(book.Known.Count==0,"offline unrelated account ignored");
            File.Delete(file);File.Delete(trace);Directory.Delete(logPath);Directory.Delete(Path.Combine(folder,"LeagueClient"));
        }
        static void Integration() {
            string origin=Console.ReadLine(),token=Console.ReadLine();
            if(!origin.StartsWith("http://127.0.0.1:")) throw new Exception("Loopback only");
            var api=new Site(origin,token);
            api.Verify();
            Assert(true,"sync credential verification");
            Reject(()=>new Site(origin,"wj_"+new string('0',64)).Verify(),"unauthorized credential");
            var book=new Ledger();var game=TestGame();
            var a=Match(game,Person(),Region,"2025",book);
            Assert(api.Upload("matches",a)=="skipped","server retry after lost response");
            Assert(api.Upload("matches",a)=="skipped","server dedup");
            book.Add(GameId(game),Settlement(TestNotification(),Person(),true,"LCU"));
            Assert(api.Upload("matches",Match(game,Person(),Region,"2025",book))=="updated","LP supplement");
            var snapshot=Snapshot(new Fixture(),Person(),Region,"2025",false);
            Assert(api.Upload("snapshots",snapshot)=="created" && api.Upload("snapshots",snapshot)=="skipped","snapshot dedup");
        }
        static IEnumerable<Control> AllControls(Control root) {
            foreach(Control child in root.Controls) {
                yield return child;
                foreach(var item in AllControls(child)) yield return item;
            }
        }
        static void Ui(Vault vault) {
            Application.EnableVisualStyles();
            Application.SetCompatibleTextRenderingDefault(false);
            using(var form=new Window(vault)) {
                form.PerformLayout();
                var controls=AllControls(form).ToList();
                Assert(!form.Visible&&controls.OfType<Button>().Select(x=>x.Text).SequenceEqual(new[]{"一键同步战绩","同步记录","设置"}),"WinForms commands");
                Assert(!controls.OfType<TextBox>().Any()&&controls.OfType<ConnectionLine>().Count()==2,"minimal UI");
                Assert(controls.OfType<Button>().All(x=>x.Width>=75&&x.Height>=35),"button layout");
                Assert(!controls.Any(x=>x.Text.EndsWith("已连接")),"no assumed connection");
                form.ClientStatus(true,"fixture");form.WebStatus(true,"fixture");
                Assert(controls.Count(x=>x.Text.EndsWith("已连接"))==2,"both connection labels");
                Render(form,"preview.png");
            }
            using(var form=new SettingsDialog(vault,Preferences.Load(vault))) {
                var controls=AllControls(form).ToList();
                Assert(controls.OfType<TextBox>().Single(x=>x.UseSystemPasswordChar).Text=="","blank masked key");
                Assert(controls.OfType<DateTimePicker>().Count(x=>x.ShowCheckBox&&!x.Checked)==1,"open ended date range");
                Assert(controls.OfType<CheckBox>().Count(x=>x.Checked)==3,"automatic defaults");
                Render(form,"settings.png");
                controls.OfType<TabControl>().Single().SelectedIndex=1;
                Render(form,"season.png");
            }
            using(var form=new HistoryDialog(vault,Preferences.Load(vault))) {
                Assert(!AllControls(form).OfType<Button>().Single().Enabled,"no pending retries");
            }
        }
        static void Render(Form form,string name) {
            if(Environment.GetEnvironmentVariable("WJ_PREVIEW")!="1") return;
            var handle=form.Handle;
            foreach(var c in AllControls(form)) handle=c.Handle;
            form.PerformLayout();
            using(var image=new System.Drawing.Bitmap(form.Width,form.Height)) {
                form.DrawToBitmap(image,new System.Drawing.Rectangle(0,0,form.Width,form.Height));
                image.Save(Path.Combine(AppDomain.CurrentDomain.BaseDirectory,name));
            }
        }
        static void Auto(Vault vault) {
            var cfg=Preferences.Load(vault);
            Assert(cfg.Monitor&&cfg.LocalEvidence&&cfg.CalendarYear&&!cfg.CanRetry,"first run");
            var options=cfg.Options();
            Assert(options.Since.AddHours(8)==new DateTime(Preferences.Today.Year,1,1),"Beijing calendar");
            var watch=new Observer();
            var id=Account(Person(),Region);
            var samples="samples/"+id;
            Assert(watch.Sample(new Fixture(),options,vault).Contains(Region),"platform from details");
            watch.Sample(new Fixture(),options,vault);
            Assert(vault.Load(samples).Count==1,"no repeat for unchanged observations");
            Assert(Text(vault.Load(samples).Values.Single(),"gameId")=="111122223333","game phase linked");
            var notices=new Ledger();
            notices.Load(vault,id);
            Assert(notices.Known.Count==1,"automatic notice capture");
            Thread.Sleep(10);
            watch.Sample(new Fixture{OtherPhase=true},options,vault);
            Assert(vault.Load(samples).Count==2&&vault.Load(samples).Values.Any(x=>Text(x,"gameId")==""),"phase uncertainty");
            options.Monitor=false;
            watch.Sample(new Fixture(),options,vault);
            Assert(vault.Load(samples).Count==2,"monitor disabled");
            Reject(()=>watch.Sample(new Fixture{Changed=true},cfg.Options(),vault),"account changed in observer");
            vault.Remove(samples);vault.Remove("notices/"+id);
            string token="wj_"+new string('a',64);
            string url="https://example.invalid";
            var creds=cfg.WithConnection(url,token);
            creds.PageLimit=18;
            creds.Remember(new Collection{Player=Person(),Region=Region},vault);
            var saved=Preferences.Load(vault);
            Assert(saved.CanRetry&&saved.Account==id&&saved.PageLimit==18&&saved.WithConnection(url,"").Token==token,"encrypted saved binding");
            Assert(!Encoding.UTF8.GetString(File.ReadAllBytes(vault.FileFor("connection"))).Contains(token),"no plaintext key");
            Reject(()=>saved.WithConnection("https://other.invalid",""),"no key forwarding");
            Assert(!saved.WithConnection("https://other.invalid",token).CanRetry,"site switch clears account binding");
            var run=new HistoryLog(vault);
            run.Write("simulation");
            run.Save("test");
            Assert(Text(HistoryLog.Read(vault).Single(),"details").Contains("simulation"),"encrypted history");
            using(var form=new SettingsDialog(vault,saved))
                Assert(!AllControls(form).Any(x=>x.Text.Contains(token)),"never prefill stored key");
            vault.Remove("connection");vault.Remove("run-history");
            var game=Game(Map("metadata",Map("matchId","HN3_111122223333"),"info",TestGame()));
            Assert(MatchShard(game)==Region&&GameId(game)=="111122223333","prefixed match metadata");
            Reject(()=>Game(Map("metadata",Map("matchId","HN3_12"),"info",TestGame())),"conflicting game identifiers");
            Reject(()=>FullGame(new Fixture(),Game("HN1_111122223333")),"mismatched platform detail");
            Assert(MatchShard(FullGame(new Fixture(),Game("HN3_111122223333")))==Region,"prefix carried to detail");
        }
        static void OfflineSettlement() {
            var notices=Rows(Json().DeserializeObject(Console.In.ReadToEnd())).ToList();
            Assert(notices.Count>0,"input missing");
            foreach(var notice in notices) {
                var parsed=Settlement(notice,Person(),true,"offline");
                Assert(parsed!=null&&Text(parsed,"deltaLP")==Text(notice,"leaguePointsDelta")&&Text(parsed,"lp")==Text(notice,"leaguePoints")&&
                    Text(parsed,"rank")==RankName(Text(notice,"tier")),"historical notice format");
            }
        }
        [STAThread]
        static int Main(string[] args) {
            try {
                if(args.Length==1&&args[0]=="--site") Integration();
                else if(args.Length==1&&args[0]=="--settlements") OfflineSettlement();
                else {
                    Mappings(); RankChecks();
                    using(var current=System.Diagnostics.Process.GetCurrentProcess()) {
                        Assert(String.Equals(LocalClient.SessionImagePath(current.Id),Application.ExecutablePath,StringComparison.OrdinalIgnoreCase),"limited-access image path in current session");
                        Assert(LocalClient.DirectoryOf(current.Id)==null,"only League client executables may own the game endpoint");
                    }
                    Assert(Site.Normalize("https://example.invalid/")=="https://example.invalid","origin");
                    Reject(()=>Site.Normalize("http://example.invalid"),"external HTTP");
                    Reject(()=>Site.Normalize("https://example.invalid/path"),"base path");
                    Reject(()=>Site.Normalize("https://user@example.invalid"),"credential URL");
                    Reject(()=>new Site("https://example.invalid","not-a-issued-sync-credential"),"non-site key");
                    var folder=Path.Combine(AppDomain.CurrentDomain.BaseDirectory,"fixture-"+Guid.NewGuid().ToString("N"));
                    Ui(new Vault(folder));Auto(new Vault(folder));Pipeline(new Vault(folder));
                    LocalReplay(folder);
                    Directory.Delete(folder);
                }
                Console.WriteLine("WJSync: "+count+" checks passed.");
                return 0;
            } catch(Exception e) {
                Console.Error.WriteLine("WJSync failed: "+e.GetType().Name+" "+e.Message+Environment.NewLine+e.StackTrace);return 1;
            }
        }
    }
}
