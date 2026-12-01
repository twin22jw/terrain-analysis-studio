(() => {
  const $ = id => document.getElementById(id);
  const API = 'https://geog328-terrain-classroom.skwldnjs57.chatgpt.site';
  const sessionKey = 'geog328-terrain-group-v1';
  const escapeHtml = value => String(value ?? '').replace(/[&<>"']/g, char => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
  const tabs = ['cloud','examples','derivatives','applications'];
  let auth = null, snapshot = null, pollTimer = null, pendingImageData = '';
  const panel = name => $(name + 'Panel');
  function activate(name) {
    for (const tab of tabs) {
      const active = tab === name;
      panel(tab).hidden = !active;
      $(tab + 'Tab').classList.toggle('active', active);
      $(tab + 'Tab').setAttribute('aria-selected', String(active));
    }
    history.replaceState(null, '', location.pathname + '?activity=' + name);
    window.scrollTo({top:0,behavior:'smooth'});
  }
  for (const tab of tabs) $(tab + 'Tab').addEventListener('click', () => activate(tab));
  const initial = new URL(location.href).searchParams.get('activity');
  if (tabs.includes(initial)) activate(initial);
  else activate('cloud');

  async function request(path,method='GET',body,code=''){
    const response=await fetch(API+path,{method,headers:{...(body?{'Content-Type':'application/json'}:{}),...(code?{Authorization:'Bearer '+code}:{})},body:body?JSON.stringify(body):undefined});
    const result=await response.json();if(!response.ok)throw Error(result.error||'Request failed');return result;
  }
  const status=(message,error=false)=>{$('groupStatus').textContent=message;$('groupStatus').classList.toggle('error',error);};
  function updateInstructorField(){
    const instructor=$('terrainGroupName').value.trim()==='GEOG328_instructor';
    $('instructorPasswordField').hidden=!instructor;
    $('terrainInstructorPassword').required=instructor;
    $('groupCodeField').hidden=instructor;
  }
  $('terrainGroupName').addEventListener('input',updateInstructorField);
  function show(role){$('groupEntry').hidden=!!role;$('groupStudent').hidden=role!=='student';$('groupInstructor').hidden=role!=='instructor';}
  function leave(){auth=null;snapshot=null;clearInterval(pollTimer);pollTimer=null;sessionStorage.removeItem(sessionKey);show(null);status('');}
  $('leaveStudent').addEventListener('click',leave);$('leaveInstructor').addEventListener('click',leave);
  function imageCard(item,removable=false){const image=item.image?`<img src="${escapeHtml(item.image)}" alt="Preview of ${escapeHtml(item.title)}" loading="lazy" referrerpolicy="no-referrer" onerror="this.replaceWith(document.createTextNode('Preview unavailable'))">`:'Preview unavailable';return `<article class="example-card"><div class="example-image">${image}</div><div class="example-body"><b>${escapeHtml(item.model)}</b><h4>${escapeHtml(item.title)}</h4><p>${escapeHtml(item.source||'Data source not yet identified')}</p><a href="${escapeHtml(item.url)}" target="_blank" rel="noopener noreferrer">Open source ↗</a>${removable?`<br><button class="secondary remove-example" data-id="${escapeHtml(item.id)}" type="button">Remove</button>`:''}</div></article>`;}
  function progress(examples){const counts=Object.fromEntries(['DTM','DSM','CHM'].map(model=>[model,examples.filter(item=>item.model===model).length]));return {counts,complete:Object.values(counts).every(count=>count>=1)};}
  function renderStudent(data){snapshot=data;const group=data.groups[0];if(!group){leave();return;}$('groupName').textContent=group.label;$('groupCode').textContent=auth.code;const p=progress(group.terrain.examples);$('exampleProgress').textContent=`${Object.entries(p.counts).map(([model,count])=>`${model}: ${count} / 1 minimum`).join(' · ')} · ${p.complete?'Complete':'Find the missing model examples'}`;$('exampleProgress').classList.toggle('complete',p.complete);$('studentExamples').innerHTML=group.terrain.examples.map(item=>imageCard(item,true)).join('')||'<p>No examples yet. Add a published source above.</p>';}
  function renderInstructor(data){snapshot=data;$('instructorCount').textContent=data.groups.length;$('instructorGroups').innerHTML=data.groups.map(group=>{const p=progress(group.terrain.examples);return `<article class="instructor-card"><h4>${escapeHtml(group.label)}</h4><p class="instructor-progress">${Object.entries(p.counts).map(([model,count])=>`${model} ${count}/1`).join(' · ')} · ${p.complete?'Complete':'In progress'}</p><div class="example-grid">${group.terrain.examples.map(item=>imageCard(item)).join('')||'<p>No examples yet.</p>'}</div></article>`;}).join('')||'<p>Waiting for groups to check in…</p>';}
  async function refresh(){if(!auth)return;try{const data=auth.role==='instructor'?await request('/instructor','POST',{groupName:'GEOG328_instructor',password:auth.password}):await request('/group','GET',null,auth.code);if(auth.role==='instructor')renderInstructor(data);else renderStudent(data);status('Connected · updates automatically.');}catch(error){if(auth.role==='instructor'&&/password|configured/i.test(error.message)){leave();status('Instructor access needs a valid password. Sign in again.',true);}else status(error.message,true);}}
  function startPolling(){clearInterval(pollTimer);pollTimer=setInterval(refresh,3000);}
  $('groupForm').addEventListener('submit',async event=>{event.preventDefault();const form=event.currentTarget,data=new FormData(form),name=String(data.get('name')||'').trim(),code=String(data.get('code')||'').trim();status('Opening workspace…');try{if(name==='GEOG328_instructor'){const password=String(data.get('password')||'');const result=await request('/instructor','POST',{groupName:name,password});auth={role:'instructor',name,password};renderInstructor(result);sessionStorage.removeItem(sessionKey);}else{const result=code?await request('/join','POST',{name,code}):await request('/groups','POST',{name});auth={role:'student',name,code:code||result.groupCode};renderStudent(result);sessionStorage.setItem(sessionKey,JSON.stringify(auth));}form.reset();updateInstructorField();show(auth.role);startPolling();status('Connected · updates automatically.');}catch(error){status(error.message,true);}});
  $('passwordForm').addEventListener('submit',async event=>{
    event.preventDefault();if(auth?.role!=='instructor')return;
    const form=event.currentTarget,data=new FormData(form);
    const current=String(data.get('current')||''),next=String(data.get('next')||''),confirm=String(data.get('confirm')||'');
    const message=$('passwordStatus');
    if(next!==confirm){message.textContent='The new passwords do not match.';return;}
    message.textContent='Saving new password…';
    try{
      await request('/instructor/password','POST',{groupName:'GEOG328_instructor',currentPassword:current,newPassword:next});
      auth.password=next;form.reset();message.textContent='Password updated. Use the new password next time you sign in.';
    }catch(error){message.textContent=error.message;}
  });
  function clearPendingImage(){pendingImageData='';$('exampleImagePreview').hidden=true;$('exampleImagePreview').removeAttribute('src');$('clearExampleImage').hidden=true;$('examplePaste').textContent='Paste an image here or choose a file';$('exampleImageFile').value='';}
  async function prepareImage(file){
    if(!['image/png','image/jpeg','image/webp'].includes(file.type))throw Error('Choose a PNG, JPEG, or WebP image.');
    const bitmap=await createImageBitmap(file);
    const canvas=document.createElement('canvas'),ctx=canvas.getContext('2d');
    let maxWidth=480,maxHeight=300,quality=.72,image='';
    for(let attempt=0;attempt<6;attempt++){
      const scale=Math.min(1,maxWidth/bitmap.width,maxHeight/bitmap.height);
      canvas.width=Math.max(1,Math.round(bitmap.width*scale));canvas.height=Math.max(1,Math.round(bitmap.height*scale));
      ctx.drawImage(bitmap,0,0,canvas.width,canvas.height);
      image=canvas.toDataURL('image/webp',quality);
      if(image.length<=35000)break;
      maxWidth=Math.round(maxWidth*.82);maxHeight=Math.round(maxHeight*.82);quality=Math.max(.4,quality-.08);
    }
    bitmap.close();
    if(image.length>35000)throw Error('This image cannot be reduced enough. Try a smaller image.');
    pendingImageData=image;$('exampleImagePreview').src=image;$('exampleImagePreview').hidden=false;$('clearExampleImage').hidden=false;$('examplePaste').textContent='Image ready · paste another or choose a different file';
  }
  $('examplePaste').addEventListener('click',()=>$('exampleImageFile').click());
  $('examplePaste').addEventListener('keydown',event=>{if(['Enter',' '].includes(event.key)){event.preventDefault();$('exampleImageFile').click();}});
  document.addEventListener('paste',async event=>{if($('groupStudent').hidden)return;const item=[...(event.clipboardData?.items||[])].find(item=>item.type.startsWith('image/'));if(!item)return;event.preventDefault();try{await prepareImage(item.getAsFile());status('Image ready to add with your example.');}catch(error){status(error.message,true);}});
  $('exampleImageFile').addEventListener('change',async event=>{const file=event.target.files[0];if(!file)return;try{await prepareImage(file);status('Image ready to add with your example.');}catch(error){status(error.message,true);}});
  $('clearExampleImage').addEventListener('click',clearPendingImage);
  $('exampleForm').addEventListener('submit',async event=>{event.preventDefault();if(auth?.role!=='student')return;const form=event.currentTarget,data=new FormData(form),id=crypto.randomUUID();status('Reading link preview and saving…');try{const result=await request('/examples/'+id,'PUT',{model:data.get('model'),title:data.get('title'),url:data.get('url'),source:data.get('source'),imageData:pendingImageData},auth.code);renderStudent(result);form.reset();clearPendingImage();status('Example saved. Add at least one example of each model.');}catch(error){status(error.message,true);}});
  $('studentExamples').addEventListener('click',async event=>{const button=event.target.closest('.remove-example');if(!button||auth?.role!=='student')return;try{renderStudent(await request('/examples/'+button.dataset.id,'DELETE',null,auth.code));}catch(error){status(error.message,true);}});
  try{const saved=JSON.parse(sessionStorage.getItem(sessionKey)||'null');if(saved?.role==='student'&&saved.code){auth=saved;show(auth.role);refresh().then(startPolling);}else sessionStorage.removeItem(sessionKey);}catch{}
})();

