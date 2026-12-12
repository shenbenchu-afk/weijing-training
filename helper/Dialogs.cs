using System;
using System.Drawing;
using System.Threading.Tasks;
using System.Windows.Forms;

namespace Wj {
    class Sheet:Form {
        protected static readonly Color Ink=Color.FromArgb(23,35,39), Gray=Color.FromArgb(83,96,98), Green=Color.FromArgb(28,114,101);
        protected Sheet(string title,int w,int h) {
            SuspendLayout();
            Text=title;
            StartPosition=FormStartPosition.CenterParent;
            FormBorderStyle=FormBorderStyle.FixedSingle;
            MaximizeBox=false;
            MinimizeBox=false;
            ShowIcon=false;
            AutoScaleMode=AutoScaleMode.Dpi;
            AutoScaleDimensions=new SizeF(96,96);
            BackColor=Color.White;
            ForeColor=Ink;
            Font=new Font("Microsoft YaHei UI",10);
            ClientSize=new Size(w,h);
        }
        protected static T Put<T>(Control parent,T child,int x,int y,int w,int h) where T:Control {
            child.SetBounds(x,y,w,h);
            parent.Controls.Add(child);
            return child;
        }
        protected static Label Caption(Control parent,string text,int x,int y,int w,int h) {
            return Put(parent,new Label{Text=text,TextAlign=ContentAlignment.MiddleLeft,UseMnemonic=false,ForeColor=Gray},x,y,w,h);
        }
        protected Button ActionButton(string label,int x,int y,int w,bool primary) {
            var b=Put(this,new Button { Text=label,FlatStyle=FlatStyle.Flat,Cursor=Cursors.Hand,
                ForeColor=primary?Color.White:Ink, BackColor=primary?Green:Color.White },x,y,w,37);
            b.FlatAppearance.BorderColor=primary?Green:Color.FromArgb(209,218,218);
            return b;
        }
    }

    sealed class SettingsDialog:Sheet {
        readonly TextBox address=new TextBox(),secret=new TextBox { UseSystemPasswordChar=true,MaxLength=160 },
            shard=new TextBox(),season=new TextBox();
        readonly DateTimePicker start=new DateTimePicker(),end=new DateTimePicker {ShowCheckBox=true};
        readonly NumericUpDown pages=new NumericUpDown {Minimum=1,Maximum=1000};
        readonly CheckBox yearly=new CheckBox(), traces=new CheckBox(), monitor=new CheckBox();
        readonly Button save,forget;
        readonly Label status;
        readonly TabControl tabs;
        readonly Vault store;
        readonly Preferences current;
        internal Preferences Result;
        bool busy;
        internal SettingsDialog(Vault vault,Preferences config):base("同步设置",470,448) {
            current=config;
            store=vault;
            tabs=Put(this,new TabControl(),20,17,430,319);
            var site=new TabPage("  网站连接  "){BackColor=Color.White};
            var options=new TabPage("  采集与赛季  "){BackColor=Color.White};
            tabs.TabPages.AddRange(new[]{site,options});
            Caption(site,"网站根地址",18,14,380,24);
            Put(site,address,18,42,382,29).Text=config.Origin;
            Caption(site,"请核对 HTTPS 域名，战绩和游戏名将在该站公开。",18,73,390,30).Font=new Font(Font.FontFamily,9);
            Caption(site,"助手专用密钥",18,116,380,24);
            Put(site,secret,18,144,382,29);
            Caption(site,config.Configured?"已加密保存。留空沿用原站密钥，换站请填写新密钥。":
                "请在网站管理员设置中创建「同步」密钥。",18,174,390,34).Font=new Font(Font.FontFamily,9);
            Caption(site,"密钥由 Windows 当前用户加密保存。\n清除本机配置后，仍需在网站撤销旧密钥。",18,214,382,57);
            Put(options,monitor,14,9,390,28).Text="助手打开时自动记录本机段位变化";
            Put(options,traces,14,40,390,28).Text="同步时核对本机留存的结算通知";
            monitor.Checked=config.Monitor; traces.Checked=config.LocalEvidence;
            Caption(options,"大区代码",16,83,83,26);
            Put(options,shard,100,83,99,28).Text=config.ShardHint;
            Caption(options,"留空自动识别",218,83,190,26);
            Caption(options,"分页上限",16,120,83,26);
            Put(options,pages,100,120,99,28).Value=config.PageLimit;
            Caption(options,"每页约 20 场，含其他队列",211,120,208,26).Font=new Font(Font.FontFamily,9);
            Put(options,yearly,14,158,391,28).Text="按北京时间自然年同步，以年份标记赛季";
            Caption(options,"赛季标记",16,196,83,26);
            Put(options,season,100,196,118,27).Text=config.Season;
            Caption(options,"起止日均含，结束日可选",229,196,186,26).Font=new Font(Font.FontFamily,9);
            foreach(var picker in new[]{start,end}) { picker.Format=DateTimePickerFormat.Custom;picker.CustomFormat="yyyy-MM-dd"; }
            Put(options,start,16,235,166,28).Value=config.Start;
            Caption(options,"至",194,235,27,27);
            Put(options,end,221,235,178,28).Value=config.End??Preferences.Today;
            end.Checked=config.End.HasValue;
            yearly.CheckedChanged+=(o,e)=>season.Enabled=start.Enabled=end.Enabled=!yearly.Checked;
            yearly.Checked=config.CalendarYear;

            status=Caption(this,"段位记录仅留在本机，点击同步才会上传。",20,338,433,44);
            forget=ActionButton("清除本机配置",20,389,127,false);
            forget.Enabled=config.Configured;
            forget.Click+=(o,e)=>{
                if(MessageBox.Show(this,"清除本机连接和偏好设置？保留同步记录和待重试数据。","清除本机配置",MessageBoxButtons.YesNo,MessageBoxIcon.Warning)!=DialogResult.Yes) return;
                try {
                    store.Remove("connection");
                    Result=new Preferences();
                    DialogResult=DialogResult.OK;
                } catch(Exception) {status.Text="无法清除。请检查本机数据目录权限。";}
            };
            save=ActionButton("验证并保存",317,389,133,true);
            save.Click+=async(o,e)=>await SaveAsync();
            AcceptButton=save;
            FormClosing+=(o,e)=>e.Cancel=busy;
            ResumeLayout(true);
        }
        async Task SaveAsync() {
            if(busy) return;
            busy=true;
            tabs.Enabled=save.Enabled=forget.Enabled=false;
            status.ForeColor=Gray;
            status.Text="正在验证网站和同步权限…";
            try {
                var next=current.WithConnection(address.Text,secret.Text);
                next.CalendarYear=yearly.Checked;
                next.PageLimit=(int)pages.Value;
                next.Monitor=monitor.Checked;
                next.LocalEvidence=traces.Checked;
                next.Start=start.Value.Date;
                next.End=end.Checked?(DateTime?)end.Value.Date:null;
                next.Season=season.Text.Trim();
                next.ShardHint=shard.Text.Trim().ToUpperInvariant();
                next.Options();
                var target=new Wj.Site(next.Origin,next.Token);
                await Task.Run(()=>target.Verify());
                next.Save(store);
                Result=next;
                secret.Clear();
            } catch(Problem e) { status.Text=e.Message; }
            catch(Exception) {status.Text="保存失败，请检查 Windows 用户和应用数据目录权限。";}
            finally {
                busy=false;
                tabs.Enabled=save.Enabled=true;
                forget.Enabled=current.Configured;
                status.ForeColor=Color.Maroon;
            }
            if(Result!=null) DialogResult=DialogResult.OK;
        }
    }

    sealed class HistoryDialog:Sheet {
        internal HistoryDialog(Vault vault,Preferences config):base("同步记录",590,480) {
            var entries=HistoryLog.Read(vault);
            Caption(this,"最近 30 次同步  ·  仅当前 Windows 用户可见",20,14,548,28);
            var list=Put(this,new ComboBox{DropDownStyle=ComboBoxStyle.DropDownList},20,50,548,28);
            var text=Put(this,new TextBox{Multiline=true,ReadOnly=true,ScrollBars=ScrollBars.Vertical,
                BackColor=Color.FromArgb(246,249,249),ForeColor=Ink,BorderStyle=BorderStyle.FixedSingle},20,93,548,300);
            foreach(var row in entries) list.Items.Add(Sync.Text(row,"date")+"    "+Sync.Text(row,"result"));
            list.SelectedIndexChanged+=(o,e)=>text.Text=Sync.Text(entries[list.SelectedIndex],"details");
            if(entries.Count>0) list.SelectedIndex=0;
            else {list.Enabled=false;text.Text="还没有同步记录。";}
            int n=config.CanRetry?vault.Load(Sync.RetryKey(config.Origin,config.Account)).Count:0;
            var label=Caption(this,n>0?config.Player+" · "+config.Region+"\n"+config.Origin:"上次同步没有待重试的记录。",20,402,378,62);
            label.AutoEllipsis=true;
            var retry=ActionButton("重试未确认项 ("+n+")",406,414,162,true);
            retry.Enabled=n>0;
            retry.DialogResult=DialogResult.Retry;
            ResumeLayout(true);
        }
    }
}
