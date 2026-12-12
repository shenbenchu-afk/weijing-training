import {el,btn,icon} from '../ui.js';

let sequence=0;
// A native modal keeps focus and Escape handling in the browser. The caller
// supplies its form, so no draft, password or one-time key survives navigation.
export function modal({title,eyebrow,kind='compact',owner,cleanup}) {
  const node=el('dialog','manage-dialog '+kind);
  const heading=el('h2','',title);
  heading.id='manage-title-'+(++sequence);
  node.setAttribute('aria-labelledby',heading.id);
  const x=btn('manage-close','',dispose,'close');
  x.setAttribute('aria-label','关闭');
  const head=el('header','manage-head',el('div','',eyebrow?el('small','',eyebrow):null,heading),x);
  const body=el('div','manage-content');
  const error=el('p','manage-error');
  error.setAttribute('role','alert');
  const controls=el('div','manage-actions');
  const form=el('form','manage-form',head,body,error,controls);
  const submit=el('button','solid-action');
  submit.type='submit';
  const cancel=btn('quiet-action','取消',dispose);
  controls.append(cancel,submit);
  node.append(form);
  function dispose(){
    if(!node.isConnected)return;
    if(node.open)node.close();
    for(const input of node.querySelectorAll('input'))input.value='';
    node.replaceChildren();node.remove();cleanup?.();
    if(owner?.isConnected&&!document.querySelector('dialog[open]'))owner.focus({preventScroll:true});
  }
  // close events are queued by the browser. Remove sensitive form fields
  // synchronously as soon as the action succeeds or the owner closes.
  const handle={close:dispose,get open(){return node.open;}};
  node.addEventListener('close',dispose,{once:true});
  node.addEventListener('dismiss-management',dispose,{once:true});
  function show(label,action,focus){
    submit.textContent=label;
    form.onsubmit=async e=>{
      e.preventDefault();
      if(submit.disabled||form.hasAttribute('aria-busy'))return;
      form.setAttribute('aria-busy','true');error.textContent='';
      const disable=[...form.querySelectorAll(':is(button,select,input[type=radio]):enabled')];
      const lock=[...form.querySelectorAll('input:not([type=radio]):not([readonly])')];
      for(const field of lock)field.readOnly=true;
      for(const b of disable)b.disabled=true;
      submit.textContent='处理中…';
      try{await action(handle);}
      catch(err){if(node.open)error.textContent=err.message||'操作失败，请重试。';}
      finally{
        form.removeAttribute('aria-busy');
        if(node.open){
          for(const b of disable)b.disabled=false;
          for(const field of lock)field.readOnly=false;
          submit.textContent=label;
        }
      }
    };
    node.addEventListener('cancel',event=>{
      event.preventDefault();
      if(!form.hasAttribute('aria-busy'))dispose();
    });
    document.body.append(node);node.showModal();
    (focus||submit).focus({preventScroll:true});
  }
  return {node,body,form,error,controls,submit,cancel,show};
}

export function field(label,input) {return el('label','manage-field',el('span','',label),input);}
export function textField(name,type='text'){
  const input=el('input');input.name=name;input.type=type;input.required=true;
  return input;
}
export function copyControl(input,label) {
  const copy=btn('quiet-action',label,async()=>{
    try{
      await navigator.clipboard.writeText(input.value);
      copy.replaceChildren(icon('check',15),'已复制');
    }catch{
      input.focus();input.select();
      copy.textContent='请按 Ctrl+C';
    }
  },'copy');
  return copy;
}
