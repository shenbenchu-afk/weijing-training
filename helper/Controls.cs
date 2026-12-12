using System;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Windows.Forms;

namespace Wj {
    // Owner drawing keeps icon shapes independent of the installed symbol fonts.
    sealed class SyncButton:Button {
        bool hover;
        internal SyncButton() {
            FlatStyle=FlatStyle.Flat;
            FlatAppearance.BorderSize=0;
            BackColor=Color.White;
            Cursor=Cursors.Hand;
            Font=new Font("Microsoft YaHei UI",16,FontStyle.Bold);
            ForeColor=Color.White;
        }
        protected override void OnMouseEnter(EventArgs e) { base.OnMouseEnter(e);hover=true;Invalidate(); }
        protected override void OnMouseLeave(EventArgs e) { base.OnMouseLeave(e);hover=false;Invalidate(); }
        protected override void OnPaint(PaintEventArgs e) {
            var g=e.Graphics;
            g.SmoothingMode=SmoothingMode.AntiAlias;
            g.Clear(Color.White);
            float s=Width/404f,d=18*s;
            var bg=Enabled?(hover?Color.FromArgb(22,98,88):Color.FromArgb(34,118,105)):Color.FromArgb(85,117,115);
            using(var path=new GraphicsPath())
            using(var brush=new SolidBrush(bg)) {
                path.AddArc(1,1,d,d,180,90);
                path.AddArc(Width-d-1,1,d,d,270,90);
                path.AddArc(Width-d-1,Height-1-d,d,d,0,90);
                path.AddArc(1,Height-1-d,d,d,90,90);
                path.CloseFigure();g.FillPath(brush,path);
            }
            int width=TextRenderer.MeasureText(g,Text,Font).Width;
            var state=g.Save();
            g.TranslateTransform((Width-width)/2f-5*s,Height/2f);
            g.ScaleTransform(s,s);
            using(var pen=new Pen(Color.White,1.85f)) {
                pen.StartCap=pen.EndCap=LineCap.Round;
                for(int turn=0;turn<2;turn++) {
                    g.DrawArc(pen,-8,-8,16,16,190,137);
                    g.DrawLines(pen,new[]{new PointF(7,-8),new PointF(7,-3.5f),new PointF(2.5f,-3.5f)});
                    g.RotateTransform(180);
                }
            }
            g.Restore(state);
            TextRenderer.DrawText(g,Text,Font,new Rectangle((int)(24*s),0,Width-(int)(24*s),Height),ForeColor,
                TextFormatFlags.HorizontalCenter|TextFormatFlags.VerticalCenter|TextFormatFlags.NoPrefix);
            if(Focused&&ShowFocusCues) ControlPaint.DrawFocusRectangle(g,new Rectangle(7,7,Width-14,Height-14),Color.White,bg);
        }
    }

    sealed class ConnectionLine:Control {
        bool? connected;
        internal ConnectionLine() {
            DoubleBuffered=true;
            Font=new Font("Microsoft YaHei UI",12);
            AccessibleRole=AccessibleRole.StaticText;
        }
        internal void Set(bool? state,string label) {
            connected=state;
            AccessibleName=Text=label;
            Invalidate();
        }
        protected override void OnPaint(PaintEventArgs e) {
            var g=e.Graphics;
            g.SmoothingMode=SmoothingMode.AntiAlias;
            var st=g.Save();
            float s=Height/46f;
            g.TranslateTransform(11*s,Height/2f);
            g.ScaleTransform(s,s);
            var color=connected==true?Color.FromArgb(19,110,83):connected==false?Color.FromArgb(161,93,25):Color.SlateGray;
            using(var pen=new Pen(color,1.8f)) {
                pen.StartCap=pen.EndCap=LineCap.Round;
                g.DrawEllipse(pen,-8,-8,16,16);
                if(connected==true) g.DrawLines(pen,new[]{new Point(-3,0),new Point(-1,3),new Point(4,-3)});
                else if(connected==false) {g.DrawLine(pen,0,-4,0,0);g.DrawLine(pen,0,3,0,3.2f);}
                else {g.DrawLine(pen,0,-4,0,0);g.DrawLine(pen,0,0,3,2);}
            }
            g.Restore(st);
            TextRenderer.DrawText(g,Text,Font,new Rectangle((int)(29*s),0,Width-(int)(29*s),Height),ForeColor,
                TextFormatFlags.VerticalCenter|TextFormatFlags.EndEllipsis|TextFormatFlags.NoPrefix);
        }
    }
    sealed class FootLink:Button {
        readonly bool gear;
        internal FootLink(string text,bool settings) {
            gear=settings;Text=text;
            Cursor=Cursors.Hand;FlatStyle=FlatStyle.Flat;FlatAppearance.BorderSize=0;
            ForeColor=Color.FromArgb(76,85,90);BackColor=Color.White;
            FlatAppearance.MouseOverBackColor=Color.FromArgb(240,247,246);
            TextAlign=settings?ContentAlignment.MiddleRight:ContentAlignment.MiddleLeft;
            Font=new Font("Microsoft YaHei UI",10.5f);
        }
        protected override void OnPaint(PaintEventArgs e) {
            base.OnPaint(e);
            if(!gear) return;
            var g=e.Graphics;g.SmoothingMode=SmoothingMode.AntiAlias;
            float s=Height/42f;
            g.TranslateTransform(Width-51*s,Height/2f);
            g.ScaleTransform(s,s);
            using(var pen=new Pen(ForeColor,1.45f)) {
                pen.LineJoin=LineJoin.Round;
                var points=new PointF[32];
                for(int i=0;i<points.Length;i++) {
                    double t=(i+.5)*Math.PI/16;
                    double r=i%4==0||i%4==3?8:6;
                    points[i]=new PointF((float)(r*Math.Cos(t)),(float)(r*Math.Sin(t)));
                }
                g.DrawPolygon(pen,points);
                g.DrawEllipse(pen,-2.5f,-2.5f,5,5);
            }
        }
    }
}
