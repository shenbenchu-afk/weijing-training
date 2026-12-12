using System;
using System.Drawing;
using System.Net;
using System.Windows.Forms;
using System.Threading;
using System.Threading.Tasks;

[assembly:System.Reflection.AssemblyVersion("2.0.0.0")]
[assembly:System.Reflection.AssemblyTitle("未境之事 · 国服战绩同步助手")]

namespace Wj {
    sealed class Window:Sheet {
        readonly Vault vault;
        readonly Sync.Observer observer=new Sync.Observer();
        readonly ConnectionLine client,website;
        readonly Button send,history,settings;
        readonly Label result;
        readonly ToolTip tips=new ToolTip {AutoPopDelay=15000};
        readonly System.Windows.Forms.Timer clock=new System.Windows.Forms.Timer {Interval=15000};
        Preferences config;
        DateTime verifyAt=DateTime.MinValue;
        Task local=Task.FromResult(true);
        CancellationTokenSource running;
        bool closing;
        const string Idle="一键同步战绩";
        const string Hint="自动读取 · 自动整理 · 自动去重 · 自动上传";

        internal Window(Vault store):base("未境之事",458,461) {
            vault=store;
            MinimizeBox=true;
            StartPosition=FormStartPosition.CenterScreen;
            Center("未境之事",20,46,19,FontStyle.Bold,Ink);
            Center("国服战绩同步助手",70,30,11,FontStyle.Regular,Gray);
            foreach(int y in new[]{124,386})
                Put(this,new Panel {BackColor=Color.FromArgb(225,230,231)},27,y,404,1);
            client=Put(this,new ConnectionLine(),27,141,404,46);
            website=Put(this,new ConnectionLine(),27,189,404,46);
            send=Put(this,new SyncButton {Text=Idle},26,247,406,75);
            result=Center(Hint,323,56,10.5f,FontStyle.Regular,Gray);
            result.AutoEllipsis=true;
            history=Put(this,new FootLink("同步记录",false),21,400,107,42);
            settings=Put(this,new FootLink("设置",true),351,400,86,42);
            try {config=Preferences.Load(vault);}
            catch(Exception) {
                config=new Preferences();
                result.Text="无法读取加密配置，请检查本机权限或重新设置。";
            }
            client.Set(null,"正在检测英雄联盟客户端…");
            website.Set(null,config.Configured?"正在验证网站连接…":"请先设置网站连接");
            send.Click+=async(o,e)=>{
                if(running!=null) { Stop();return; }
                if(!config.Configured&&!Configure()) return;
                await Run(false);
            };
            history.Click+=async(o,e)=>{
                try {
                    using(var list=new HistoryDialog(vault,config)) {
                        if(list.ShowDialog(this)==DialogResult.Retry) await Run(true);
                    }
                } catch(Exception) {result.Text="无法读取记录，请检查本机加密存储。";}
            };
            settings.Click+=(o,e)=>Configure();
            clock.Tick+=(o,e)=>Probe();
            Shown+=(o,e)=>{clock.Start();Probe();};
            FormClosing+=(o,e)=>{
                closing=true;
                clock.Stop();
                if(running!=null) {e.Cancel=true;Stop();}
                else if(!local.IsCompleted) {
                    e.Cancel=true;
                    if(Visible) { Hide(); CloseAfterProbe(); }
                }
            };
            FormClosed+=(o,e)=>{ clock.Dispose();tips.Dispose(); };
            ResumeLayout(true);
        }

        async void CloseAfterProbe() {
            await local;
            if(!IsDisposed) Close();
        }
        Label Center(string text,int y,int height,float size,FontStyle style,Color color) {
            var item=Caption(this,text,20,y,418,height);
            item.Font=new Font(Font.FontFamily,size,style);
            item.TextAlign=ContentAlignment.MiddleCenter;
            item.ForeColor=color;
            return item;
        }
        internal void ClientStatus(bool ok,string detail) {
            client.Set(ok,ok?"英雄联盟客户端已连接":"英雄联盟客户端未就绪");
            tips.SetToolTip(client,detail);
            client.AccessibleDescription=detail;
        }
        internal void WebStatus(bool ok,string detail) {
            website.Set(ok,ok?"网站已连接":"网站连接异常，请检查设置");
            tips.SetToolTip(website,detail);
            website.AccessibleDescription=detail;
            verifyAt=DateTime.UtcNow.AddSeconds(ok?120:30);
        }
        void Probe() {
            if(running!=null||closing) return;
            if(local.IsCompleted) local=ProbeLocal(config);
            if(config.Configured&&DateTime.UtcNow>=verifyAt) {
                verifyAt=DateTime.UtcNow.AddMinutes(2);
                ProbeSite(config);
            }
        }
        async Task ProbeLocal(Preferences active) {
            bool ok=false;
            string message;
            try {
                message=await Task.Run(()=>observer.Sample(LocalClient.Find(),active.Options(),vault));
                ok=true;
            } catch(Problem error) { message=error.Message; }
            catch(Exception) {message="请核对客户端、本机加密存储及应用数据目录权限。";}
            if(!closing && config==active) ClientStatus(ok,message);
        }
        async void ProbeSite(Preferences active) {
            bool ok=false;
            string message=active.Origin;
            try {
                await Task.Run(()=>new Wj.Site(active.Origin,active.Token).Verify());
                ok=true;
            } catch(Problem error) {message=error.Message;}
            catch(Exception) {message="暂时无法连接网站。";}
            if(!closing && config==active && running==null) WebStatus(ok,message);
        }
        bool Configure() {
            using(var dialog=new SettingsDialog(vault,config)) {
                if(dialog.ShowDialog(this)!=DialogResult.OK) return false;
                config=dialog.Result;
                result.Text=Hint;
                if(config.Configured) WebStatus(true,config.Origin);
                else {
                    website.Set(null,"请先设置网站连接");
                    tips.SetToolTip(website,"");
                }
            }
            Probe();
            return config.Configured;
        }
        void Stop() {
            if(running==null||running.IsCancellationRequested) return;
            running.Cancel();send.Enabled=false;result.Text="正在停止，等待当前请求结束…";
        }
        async Task Run(bool retry) {
            if(running!=null||closing) return;
            running=new CancellationTokenSource();
            var cancel=running.Token;
            history.Enabled=settings.Enabled=false;
            send.Text="停止同步";
            result.Text=retry?"正在重试上次未确认的记录…":"正在读取国服单双排战绩…";
            var run=new HistoryLog(vault);
            string summary="同步未完成";
            var progress=new Progress<string>(line=>{
                if(running!=null&&cancel==running.Token&&!cancel.IsCancellationRequested) result.Text=line;
            });
            Action<string> log=line=>{run.Write(line);((IProgress<string>)progress).Report(line);};
            try {
                await local;
                cancel.ThrowIfCancellationRequested();
                var site=new Wj.Site(config.Origin,config.Token);
                var selection=config.Options();
                Sync.Collection data;
                if(retry) {
                    if(!config.CanRetry) throw new Problem("重试需要上次保存的站点和账号。");
                    data=new Sync.Collection {SavedId=config.Account,Region=config.Region};
                    log("重试上次同步 · "+config.Player+" · "+config.Region);
                } else {
                    log("正在读取国服单双排战绩 · "+selection.Season);
                    data=await Task.Run(()=>Sync.Collect(LocalClient.Find(),selection,vault,log,cancel));
                    cancel.ThrowIfCancellationRequested();
                    ClientStatus(true,Sync.Display(data.Player)+" · "+data.Region);
                    if(config.Account!=data.Id) {
                        string question=Sync.Display(data.Player)+"  ·  "+data.Region+"  ·  "+selection.Season+
                            Environment.NewLine+config.Origin+Environment.NewLine+Environment.NewLine+
                            "确认同步到该站点？游戏名和战绩将公开。下次使用相同账号时将直接同步。";
                        if(MessageBox.Show(this,question,"核对账号与网站",MessageBoxButtons.YesNo,MessageBoxIcon.Question,MessageBoxDefaultButton.Button2)!=DialogResult.Yes)
                            throw new OperationCanceledException();
                    }
                    config.Remember(data,vault);
                }
                log("正在同步，未确认的数据将加密保留。");
                var report=await Task.Run(()=>Sync.Dispatch(data,config.Origin,site.Upload,vault,log,cancel));
                summary=String.Format("新增 {0}  ·  更新 {1}  ·  重复 {2}  ·  失败 {3}",
                    report.Created,report.Updated,report.Skipped,data.Rejected+report.Rejected);
                if(report.Remaining>0) summary+="  ·  待重试 "+report.Remaining;
                if(report.Rejected+data.Rejected>0) run.Write("请核对以上失败原因。待重试记录保留在本机。");
            } catch(OperationCanceledException) {summary="已停止同步";}
            catch(Problem error) {summary=error.Message;}
            catch(Exception) {summary="同步未完成，请核对客户端、网络和本机存储。";}
            finally {
                run.Write(summary);
                try {run.Save(summary);}
                catch(Exception) {summary+="（本机记录保存失败）";}
                result.Text=summary;
                running.Dispose();running=null;
                send.Text=Idle;
                send.Enabled=history.Enabled=settings.Enabled=true;
                verifyAt=DateTime.MinValue;
                if(closing) Close();
                else Probe();
            }
        }
        [STAThread]
        static void Main() {
            using(var gate=new Mutex(false,@"Local\WjTrainingSync.1")) {
                try { if(!gate.WaitOne(0)) {MessageBox.Show("助手已在运行。");return;} } catch(AbandonedMutexException) {}
                ServicePointManager.SecurityProtocol=SecurityProtocolType.Tls12;
                Application.EnableVisualStyles();
                Application.SetCompatibleTextRenderingDefault(false);
                try { Application.Run(new Window(new Vault(Vault.Folder))); }
                catch(Exception) { MessageBox.Show("无法启动。请检查 Windows 组件及本机应用数据目录权限。"); }
                finally { gate.ReleaseMutex(); }
            }
        }
    }
}
