import {createInterface} from 'node:readline/promises'
import {Writable} from 'node:stream'
const url=new URL(process.argv[2])
if(url.protocol!=='https:'&&!['localhost','127.0.0.1'].includes(url.hostname))throw Error('请使用 HTTPS。')
if(!process.stdin.isTTY)throw Error('请在交互式终端中运行。')
const input=createInterface({input:process.stdin,output:new Writable({write(_,__,cb){cb()}}),terminal:true})
const ask=async prompt=>{process.stdout.write(prompt);const val=await input.question('');console.log();return val}
try{
  const token=await ask('BOOTSTRAP_TOKEN（输入隐藏） ')
  const password=await ask('新管理员密码（12 至 128 位，输入隐藏） ')
  if(password!==await ask('再次输入密码 '))throw Error('两次输入不同。')
  const res=await fetch(url.origin+'/api/session/setup',{method:'POST',redirect:'error',headers:{
    'Content-Type':'application/json','X-Bootstrap-Token':token,'X-WJ-Request':'1',Origin:url.origin
  },body:JSON.stringify({username:'admin',password})})
  if(!res.ok)throw Error((await res.json()).message)
  await fetch(url.origin+'/api/session',{method:'DELETE',redirect:'error',headers:{
    'X-WJ-Request':'1',Origin:url.origin,Cookie:res.headers.get('set-cookie').split(';')[0]
  }})
  console.log('已初始化 admin。请删除 BOOTSTRAP_TOKEN 并通过设置页登录。')
}finally{input.close()}
