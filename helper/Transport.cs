using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Linq;
using System.Net;
using System.Management;
using System.Runtime.InteropServices;
using System.Security.Cryptography;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;
using Microsoft.Win32.SafeHandles;
using Row=System.Collections.Generic.Dictionary<string,object>;

namespace Wj {
    internal interface IClient {
        object Read(string route);
    }
    internal class LocalClient:IClient {
        readonly int owner;
        readonly string directory;
        readonly int port;
        readonly string credential;
        public string DirectoryPath { get { return directory; } }

        [DllImport("iphlpapi.dll")]
        static extern uint GetExtendedTcpTable(IntPtr table, ref int size, bool order, int family, int tableClass, uint reserved);
        const uint ProcessQueryLimitedInformation=0x1000;
        [DllImport("kernel32.dll")]
        static extern SafeProcessHandle OpenProcess(uint access,bool inherit,int pid);
        [DllImport("kernel32.dll")]
        static extern bool ProcessIdToSessionId(int pid,out int session);
        [DllImport("kernel32.dll",CharSet=CharSet.Unicode,ExactSpelling=true,SetLastError=true)]
        static extern bool QueryFullProcessImageNameW(SafeProcessHandle process,uint flags,StringBuilder path,ref int size);

        // Match the IPv4 listener to the verified client process. Never send to an unchecked port.
        static int Owner(int port) {
            int size=0;
            if(GetExtendedTcpTable(IntPtr.Zero,ref size,false,2,3,0)!=122 || size<4) return 0;
            IntPtr table=Marshal.AllocHGlobal(size);
            try {
                if(GetExtendedTcpTable(table,ref size,false,2,3,0)!=0) return 0;
                int count=Marshal.ReadInt32(table);
                int verified=0;
                if(count>(size-4)/24) return 0;
                for(int i=0;i<count;i++) {
                    int off=4+24*i, addr=Marshal.ReadInt32(table,off+4);
                    int p=(ushort)IPAddress.NetworkToHostOrder(Marshal.ReadInt16(table,off+8));
                    if(port==p && (addr==0 || addr==0x0100007f)) {
                        int pid=Marshal.ReadInt32(table,off+20);
                        if(verified!=0 && pid!=verified) return 0;
                        verified=pid;
                    }
                }
                return verified;
            } finally { Marshal.FreeHGlobal(table); }
        }
        internal static string SessionImagePath(int pid) {
            if(pid<=0) return null;
            using(var handle=OpenProcess(ProcessQueryLimitedInformation,false,pid))
            using(var current=Process.GetCurrentProcess()) {
                int session;
                if(handle.IsInvalid||!ProcessIdToSessionId(pid,out session)||session!=current.SessionId) return null;
                // Some client builds allow image-path queries but deny main-module enumeration.
                for(int capacity=512;capacity<=32768;capacity*=2) {
                    var path=new StringBuilder(capacity);
                    int size=capacity;
                    if(QueryFullProcessImageNameW(handle,0,path,ref size)) return path.ToString();
                    if(Marshal.GetLastWin32Error()!=122) return null;
                }
                return null;
            }
        }
        internal static string DirectoryOf(int pid) {
            var path=SessionImagePath(pid);
            var name=Path.GetFileName(path);
            if(!String.Equals(name,"LeagueClient.exe",StringComparison.OrdinalIgnoreCase) &&
                !String.Equals(name,"LeagueClientUx.exe",StringComparison.OrdinalIgnoreCase)) return null;
            return Path.GetDirectoryName(path);
        }
        LocalClient(int pid,int number,string password) {
            directory=DirectoryOf(pid);
            port=number;
            owner=Owner(port);
            if(directory==null || !String.Equals(directory,DirectoryOf(owner),StringComparison.OrdinalIgnoreCase))
                throw new Problem("无法核对本机客户端端口。");
            credential="Basic "+Convert.ToBase64String(Encoding.ASCII.GetBytes("riot:"+password));
        }
        static LocalClient Open(int pid,string number,string password) {
            int value;
            if(!int.TryParse(number,out value)||value<1||value>65535||!Regex.IsMatch(password,@"^[\x21-\x7E]{1,512}$")) return null;
            return new LocalClient(pid,value,password);
        }
        public static LocalClient Find() {
            var clients=Process.GetProcessesByName("LeagueClientUx").Concat(Process.GetProcessesByName("LeagueClient")).ToArray();
            try {
                foreach(var proc in clients) try {
                    var dir=DirectoryOf(proc.Id);
                    if(dir==null) continue;
                    string path=Path.Combine(dir,"lockfile");
                    if(!File.Exists(path)||new FileInfo(path).Length>2048) continue;
                    string[] parts;
                    using(var file=File.Open(path,FileMode.Open,FileAccess.Read,FileShare.ReadWrite))
                    using(var reader=new StreamReader(file,Encoding.ASCII)) parts=reader.ReadToEnd().Trim().Split(':');
                    if(parts.Length!=5||parts[4]!="https"||parts[1]!=proc.Id.ToString()||!parts[0].Equals(proc.ProcessName,StringComparison.OrdinalIgnoreCase)) continue;
                    var client=Open(proc.Id,parts[2],parts[3]);
                    if(client!=null) return client;
                } catch(Exception) { /* Some CN builds do not publish a lockfile. */ }
                foreach(var proc in clients) try {
                    if(!proc.ProcessName.Equals("LeagueClientUx",StringComparison.OrdinalIgnoreCase)||DirectoryOf(proc.Id)==null) continue;
                    // Use only the local API parameters for the specific UX instance. No shell, logging or persistence.
                    using(var search=new ManagementObjectSearcher("SELECT CommandLine FROM Win32_Process WHERE Name='LeagueClientUx.exe' AND ProcessId="+proc.Id))
                    using(var instances=search.Get()) foreach(ManagementObject item in instances) {
                        string cmd=item["CommandLine"] as string ?? "";
                        string number=Regex.Match(cmd,"(?:^|[\\s\"])--app-port=(\\d{1,5})(?=[\\s\"]|$)").Groups[1].Value;
                        string pass=Regex.Match(cmd,"(?:^|[\\s\"])--remoting-auth-token=([^\\s\"]{1,512})(?=[\\s\"]|$)").Groups[1].Value;
                        var client=Open(proc.Id,number,pass);
                        if(client!=null) return client;
                    }
                } catch(Exception) {}
                throw new Problem("未找到可核实的本机客户端。请登录国服，进入大厅，以同一 Windows 用户运行助手。");
            } finally { foreach(var proc in clients) proc.Dispose(); }
        }
        internal static string ReadBody(WebResponse response,int limit) {
            if(response.ContentLength>limit) throw new InvalidDataException();
            using(var input=response.GetResponseStream())
            using(var output=new MemoryStream()) {
                var chunk=new byte[8192];
                int n;
                while((n=input.Read(chunk,0,chunk.Length))>0) {
                    if(output.Length+n>limit) throw new InvalidDataException();
                    output.Write(chunk,0,n);
                }
                return Encoding.UTF8.GetString(output.ToArray()).TrimStart('\ufeff');
            }
        }
        static bool Allowed(string path) {
            return Regex.IsMatch(path,@"^/(?:riotclient/region-locale|lol-summoner/v1/current-summoner|lol-gameflow/v1/session|lol-ranked/v1/(?:current-ranked-stats|current-lp-change-notification|notifications|eos-notifications|ranked-stats/[A-Za-z0-9_-]{12,128})|lol-match-history/v1/(?:games/[0-9]{1,19}|(?:current-summoner/match-history|products/lol/[A-Za-z0-9_-]{1,128}/matches)(?:\?begIndex=[0-9]{1,7}&endIndex=[0-9]{1,7})?))\z");
        }
        public object Read(string path) {
            if(!Allowed(path)) throw new Problem("未知本机读取路径。");
            try {
                if(Owner(port)!=owner || DirectoryOf(owner)!=directory) throw new Problem("客户端已变更，请重新同步。");
                var req=(HttpWebRequest)WebRequest.Create("https://127.0.0.1:"+port+path);
                req.Proxy=null;
                req.AllowAutoRedirect=false;
                req.KeepAlive=false;
                req.Timeout=req.ReadWriteTimeout=path.StartsWith("/lol-match-history/")?25000:5500;
                req.Accept="application/json";
                // This exception is per local request, never a process-wide TLS bypass.
                req.ServerCertificateValidationCallback=(s,c,h,e)=>Owner(port)==owner && DirectoryOf(owner)==directory;
                req.Headers[HttpRequestHeader.Authorization]=credential;
                using(var response=(HttpWebResponse)req.GetResponse()) {
                    return response.StatusCode==HttpStatusCode.OK?Sync.Json().DeserializeObject(ReadBody(response,24*1024*1024)):null;
                }
            } catch(WebException ex) {
                if(ex.Response!=null) ex.Response.Dispose();
                return null;
            } catch(Problem) { throw; }
            catch(Exception) { return null; }
        }
    }

    // Per-user protected files. Binding a key to its exact origin prevents accidental forwarding on a URL edit.
    internal class Vault {
        readonly string root;
        internal Vault(string folder) { root=folder; Directory.CreateDirectory(root); }
        internal static string Folder { get { return Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),"WJTrainingSync"); } }
        internal string FileFor(string scope) { return Path.Combine(root,Sync.Hash(scope)+".dat"); }
        internal void Save(string scope,object item) {
            string path=FileFor(scope),tmp=path+"."+Guid.NewGuid().ToString("N")+".tmp";
            byte[] bytes=Encoding.UTF8.GetBytes(Sync.Json().Serialize(item));
            try {
                var cipher=ProtectedData.Protect(bytes,Encoding.UTF8.GetBytes(scope),DataProtectionScope.CurrentUser);
                File.WriteAllBytes(tmp,cipher);
                if(File.Exists(path)) File.Replace(tmp,path,null);
                else File.Move(tmp,path);
            } finally { Array.Clear(bytes,0,bytes.Length); if(File.Exists(tmp)) File.Delete(tmp); }
        }
        internal Row Load(string scope) {
            string path=FileFor(scope);
            if(!File.Exists(path)) return new Row();
            var plain=ProtectedData.Unprotect(File.ReadAllBytes(path),Encoding.UTF8.GetBytes(scope),DataProtectionScope.CurrentUser);
            try { return Sync.Obj(Sync.Json().DeserializeObject(Encoding.UTF8.GetString(plain))); }
            finally { Array.Clear(plain,0,plain.Length); }
        }
        internal void Remove(string scope) { File.Delete(FileFor(scope)); }
    }

    internal class Site {
        internal readonly string Origin;
        readonly string token;
        internal static string Normalize(string address) {
            Uri value;
            if(!Uri.TryCreate(address.Trim(),UriKind.Absolute,out value)||value.AbsolutePath!="/"||value.Query!=""||
               value.Fragment!=""||value.UserInfo!=""||!(value.Scheme=="https"||value.Scheme=="http"&&value.Host=="127.0.0.1"))
                throw new Problem("填写网站 HTTPS 根地址。仅本机 127.0.0.1 可用 HTTP。");
            return value.GetLeftPart(UriPartial.Authority);
        }
        internal Site(string origin,string key) {
            Origin=Normalize(origin);
            if(!Regex.IsMatch(key,@"^wj_[a-f0-9]{64}\z")) throw new Problem("请提供同步专用密钥。");
            token=key;
        }
        internal void Verify() {
            try {
                var request=(HttpWebRequest)WebRequest.Create(Origin+"/api/sync/status");
                request.Method="GET";
                request.AllowAutoRedirect=false;
                request.Accept="application/json";
                request.Headers[HttpRequestHeader.Authorization]="Bearer "+token;
                request.Timeout=request.ReadWriteTimeout=8000;
                using(var response=(HttpWebResponse)request.GetResponse()) {
                    if(response.StatusCode!=HttpStatusCode.OK || !response.ContentType.StartsWith("application/json",StringComparison.OrdinalIgnoreCase))
                        throw new Problem("请核对网站地址，需直连同步服务。");
                    var status=Sync.Json().DeserializeObject(LocalClient.ReadBody(response,8192));
                    if(!true.Equals(Sync.Get(status,"ok"))||Sync.Text(status,"scope")!="sync"||Sync.Text(status,"queueId")!="420")
                        throw new Problem("站点未返回有效的同步授权。");
                }
            } catch(WebException error) {
                using(var response=error.Response as HttpWebResponse) {
                    if(response!=null) {
                        int code=(int)response.StatusCode;
                        if(code==401||code==403) throw new Problem("同步密钥无效、已撤销或权限不符。");
                        if(code==404||code==405) throw new Problem("网站尚未支持同步连接检查，请更新后端。");
                    }
                }
                throw new Problem("网站连接失败，请检查地址和网络。");
            } catch(Problem) { throw; }
            catch(Exception) { throw new Problem("网站响应异常，请检查地址和服务版本。"); }
        }

        internal string Upload(string kind, Row payload) {
            if(kind!="snapshots"&&kind!="matches") throw new Problem("不支持此上传类型。");
            byte[] body=Encoding.UTF8.GetBytes(Sync.Json().Serialize(payload));
            for(int attempt=0;attempt<3;attempt++) {
                if(attempt>0) Thread.Sleep(attempt*1000);
                try {
                    var req=(HttpWebRequest)WebRequest.Create(Origin+"/api/sync/"+kind);
                    req.AllowAutoRedirect=false;
                    req.Method="POST";
                    req.ContentType="application/json; charset=utf-8";
                    req.Headers[HttpRequestHeader.Authorization]="Bearer "+token;
                    req.Timeout=req.ReadWriteTimeout=20000;
                    req.ContentLength=body.Length;
                    using(var stream=req.GetRequestStream()) stream.Write(body,0,body.Length);
                    using(var res=(HttpWebResponse)req.GetResponse()) {
                        if((int)res.StatusCode>=300) throw new Problem("网站要求重定向，已拒绝转发密钥。");
                        string action=Sync.Text(Sync.Json().DeserializeObject(LocalClient.ReadBody(res,65536)),"action");
                        if(new[]{"created","updated","skipped"}.Contains(action)) return action;
                        throw new Problem("同步响应格式无效，请核对站点版本。");
                    }
                } catch(WebException e) {
                    using(var error=e.Response as HttpWebResponse) {
                        int status=error==null?0:(int)error.StatusCode;
                        if(status==401||status==403) throw new Problem("密钥错误、已撤销或权限不符。");
                        if(status==409) throw new InvalidRecord("战绩或身份存在冲突，未覆盖。请管理员核对。");
                        if(status==429) throw new Problem("网站限流，请稍后重试。");
                        if(status==0 || status>=500 || status==408) continue;
                        if(status==400||status==422) {
                            string code="";
                            try {
                                string val=Sync.Text(Sync.Json().DeserializeObject(LocalClient.ReadBody(error,65536)),"code");
                                if(Regex.IsMatch(val,"^[a-zA-Z_0-9]{1,50}$")&&!val.Contains(token)) code=" · "+val;
                            } catch(Exception) {}
                            throw new InvalidRecord("上传字段校验失败 HTTP "+status+code);
                        }
                        throw new Problem("网站拒绝同步 HTTP "+status);
                    }
                } catch(IOException) {}
            }
            throw new Problem("网络、证书或站点暂时不可用，三次尝试未完成。");
        }
    }
}
