using System;
using System.Globalization;
using System.Text.RegularExpressions;
using System.Collections.Generic;
using System.Linq;
using Row=System.Collections.Generic.Dictionary<string,object>;

namespace Wj {
    // All persisted fields (including the old 1.0 connection schema) share a single DPAPI envelope.
    sealed class Preferences {
        internal string Origin="", Token="", ShardHint="", Season="", Account="", Region="", Player="";
        internal bool LocalEvidence=true, Monitor=true, CalendarYear=true;
        internal int PageLimit=10;
        internal DateTime Start;
        internal DateTime? End;
        internal bool Configured { get { return Origin!="" && Token!=""; } }
        internal bool CanRetry { get { return Configured && Account!="" && Region!=""; } }
        internal static DateTime Today { get { return DateTime.UtcNow.AddHours(8).Date; } }
        internal Preferences() {
            Start=new DateTime(Today.Year,1,1);
            Season=Today.Year.ToString(CultureInfo.InvariantCulture);
        }
        internal static Preferences Load(Vault vault) {
            var saved=vault.Load("connection");
            var result=new Preferences();
            result.Origin=Sync.Text(saved,"origin");
            result.Token=Sync.Text(saved,"key");
            result.ShardHint=Sync.Text(saved,"region");
            result.Account=Sync.Text(saved,"account");
            result.Region=Sync.Text(saved,"shard");
            result.Player=Sync.Text(saved,"name");
            result.LocalEvidence=!false.Equals(Sync.Get(saved,"evidence"));
            result.Monitor=!false.Equals(Sync.Get(saved,"monitor"));
            result.CalendarYear=Sync.Get(saved,"calendar")==null ? Sync.Text(saved,"season")=="" : true.Equals(Sync.Get(saved,"calendar"));
            int limit;
            if(int.TryParse(Sync.Text(saved,"pages"),out limit) && limit>=1 && limit<=1000) result.PageLimit=limit;
            if(!result.CalendarYear) {
                result.Season=Sync.Text(saved,"season");
                DateTime date;
                if(ReadDate(saved,"since",out date)) result.Start=date;
                if(ReadDate(saved,"until",out date)) result.End=date;
            }
            return result;
        }
        static bool ReadDate(Row row,string key,out DateTime date) {
            return DateTime.TryParseExact(Sync.Text(row,key),"yyyy-MM-dd",CultureInfo.InvariantCulture,DateTimeStyles.None,out date);
        }
        internal void Save(Vault vault) {
            vault.Save("connection",Sync.Map("origin",Origin,"key",Token,"region",ShardHint,"season",Season,
                "since",Start.ToString("yyyy-MM-dd",CultureInfo.InvariantCulture),
                "until",End.HasValue?End.Value.ToString("yyyy-MM-dd",CultureInfo.InvariantCulture):null,
                "account",Account,"shard",Region,"name",Player,"pages",PageLimit,"monitor",Monitor,
                "evidence",LocalEvidence,"calendar",CalendarYear));
        }
        internal Preferences WithConnection(string address,string secret) {
            var copy=(Preferences)MemberwiseClone();
            copy.Origin=Site.Normalize(address);
            if(copy.Origin!=Origin) {
                copy.Token="";
                copy.Account=copy.Region=copy.Player="";
            }
            if(secret.Trim()!="") copy.Token=secret.Trim();
            if(copy.Token=="") throw new Problem("请为此网站填写同步专用密钥。");
            return copy;
        }
        static DateTime BeijingMidnight(DateTime date) {
            return new DateTimeOffset(DateTime.SpecifyKind(date.Date,DateTimeKind.Unspecified),TimeSpan.FromHours(8)).UtcDateTime;
        }
        internal Sync.Selection Options() {
            string season=CalendarYear ? Today.Year.ToString(CultureInfo.InvariantCulture) : Season;
            if(!Regex.IsMatch(season,@"^[A-Za-z0-9_.\-]{1,32}$"))
                throw new Problem("赛季名称请用 1 至 32 位字母、数字、点、短横线或下划线。");
            if(ShardHint!="") Sync.Resolve(new string[0],ShardHint);
            DateTime since=CalendarYear?new DateTime(Today.Year,1,1):Start;
            DateTime until=CalendarYear||!End.HasValue ? DateTime.MaxValue : BeijingMidnight(End.Value.AddDays(1));
            if(since>Today) throw new Problem("开始日期不能晚于今天。");
            if(until<=BeijingMidnight(since)) throw new Problem("开始日期不能晚于截止日期。");
            return new Sync.Selection {
                ShardHint=ShardHint,Season=season,Since=BeijingMidnight(since),Until=until,
                PageLimit=PageLimit,LocalEvidence=LocalEvidence,Monitor=Monitor
            };
        }
        internal void Remember(Sync.Collection data,Vault vault) {
            Account=data.Id;
            Region=data.Region;
            Player=Sync.Display(data.Player);
            Save(vault);
        }
    }

    sealed class HistoryLog {
        readonly List<string> lines=new List<string>();
        readonly Vault vault;
        const string Scope="run-history";
        internal HistoryLog(Vault store) { vault=store; }
        internal void Write(string message) {
            if(lines.Count>=350) lines.RemoveAt(1);
            lines.Add(DateTime.Now.ToString("HH:mm:ss")+"   "+message);
        }
        internal void Save(string result) {
            var row=Sync.Map("date",DateTime.Now.ToString("yyyy-MM-dd HH:mm"),"result",result,
                "details",String.Join(Environment.NewLine,lines));
            var entries=new[]{row}.Concat(Read(vault)).Take(30).ToArray();
            vault.Save(Scope,Sync.Map("items",entries));
        }
        internal static List<Row> Read(Vault vault) {
            return Sync.Rows(Sync.Get(vault.Load(Scope),"items")).ToList();
        }
    }
}
