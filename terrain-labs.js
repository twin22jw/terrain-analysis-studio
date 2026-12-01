(() => {
  const $ = id => document.getElementById(id);
  const clamp = (v, low, high) => Math.max(low, Math.min(high, v));
  const campusCorners = {
    sw:[48.45885336801622,-123.31760613910292],
    ne:[48.46698301632205,-123.30548148535232]
  };

  async function startViewshed() {
    try {
      const response = await fetch('uvic-cloud.json?v=ring-1');
      if (!response.ok) throw Error('campus grid unavailable');
      const data = await response.json();
      const size = data.grid.size, z = data.dtm.map(point => point[2]);
      const bounds = [campusCorners.sw, campusCorners.ne];
      if (typeof L === 'undefined') throw Error('map library unavailable');
      const map = L.map('viewshedMap', {scrollWheelZoom:true});
      L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
        maxZoom:19, attribution:'© OpenStreetMap contributors'
      }).addTo(map);
      map.createPane('viewshedFootprint');
      map.getPane('viewshedFootprint').style.zIndex=450;
      map.getPane('viewshedFootprint').style.pointerEvents='none';
      const frame = L.rectangle(bounds, {color:'#da713a', weight:2, fill:false}).addTo(map);
      const insetFraction=30/size;
      const sceneFrame=L.rectangle([
        [bounds[0][0]+insetFraction*(bounds[1][0]-bounds[0][0]),bounds[0][1]+insetFraction*(bounds[1][1]-bounds[0][1])],
        [bounds[1][0]-insetFraction*(bounds[1][0]-bounds[0][0]),bounds[1][1]-insetFraction*(bounds[1][1]-bounds[0][1])]
      ],{pane:'viewshedFootprint',color:'#7852a5',weight:3,dashArray:'6 4',fill:false,interactive:false}).addTo(map);
      map.fitBounds(frame.getBounds().pad(.06));
      const canvas = document.createElement('canvas');
      canvas.width = canvas.height = size;
      const ctx = canvas.getContext('2d');
      let overlay, marker, observer=[Math.floor(size/2),Math.floor(size/2)];
      const visibility=new Uint8Array(size*size);
      const scene=$('viewshed3d'), sceneCtx=scene.getContext('2d');
      let yaw=-.65,pitch=.83,zoom=1,panX=0,panY=0,drag=null;
      const sampleStep=3,meshInset=30,vertices=[],faces=[];
      const minGround=Math.min(...z);
      function displayElevation(col,row){
        const neighbours=[];
        for(let dy=-2;dy<=2;dy++)for(let dx=-2;dx<=2;dx++)neighbours.push(z[clamp(row+dy,0,size-1)*size+clamp(col+dx,0,size-1)]);
        neighbours.sort((a,b)=>a-b);
        return (neighbours[Math.floor(neighbours.length/2)]-minGround)*2;
      }
      for(let row=meshInset;row<size-meshInset;row+=sampleStep)for(let col=meshInset;col<size-meshInset;col+=sampleStep)vertices.push({col,row,elevation:displayElevation(col,row),visible:1});
      const side=Math.ceil((size-2*meshInset)/sampleStep);
      for(let row=0;row<side-1;row++)for(let col=0;col<side-1;col++){
        const a=row*side+col,b=a+1,c=a+side,d=c+1;
        faces.push([a,b,c],[b,d,c]);
      }
      function renderScene(){
        const width=scene.width,height=scene.height,scale=.48*width/(size-2*meshInset)*zoom;
        sceneCtx.fillStyle='#edf3f0';sceneCtx.fillRect(0,0,width,height);
        const cy=Math.cos(yaw),sy=Math.sin(yaw),cp=Math.cos(pitch),sp=Math.sin(pitch);
        const project=(col,row,elevation)=>{
          const x=col-size/2,y=row-size/2;
          const rx=x*cy-y*sy,depth=x*sy+y*cy;
          return {x:width/2+panX+rx*scale,y:height*.62+panY+depth*sp*scale-elevation*cp*scale,depth};
        };
        const points=vertices.map(v=>project(v.col,v.row,v.elevation));
        const ordered=faces.map(f=>({f,depth:(points[f[0]].depth+points[f[1]].depth+points[f[2]].depth)/3})).sort((a,b)=>b.depth-a.depth);
        for(const {f} of ordered){
          const [a,b,c]=f.map(i=>points[i]);
          const present=f.reduce((sum,i)=>sum+vertices[i].visible,0)>=2;
          const mean=f.reduce((sum,i)=>sum+vertices[i].elevation,0)/3;
          sceneCtx.fillStyle=present?`hsl(151 43% ${43+Math.min(15,mean*.25)}%)`:`hsl(214 14% ${47+Math.min(14,mean*.25)}%)`;
          sceneCtx.strokeStyle='#ffffff35';sceneCtx.lineWidth=.6;
          sceneCtx.beginPath();sceneCtx.moveTo(a.x,a.y);sceneCtx.lineTo(b.x,b.y);sceneCtx.lineTo(c.x,c.y);sceneCtx.closePath();sceneCtx.fill();sceneCtx.stroke();
        }
        const compassX=55,compassY=height-55;
        sceneCtx.font='bold 16px system-ui';sceneCtx.textAlign='center';sceneCtx.textBaseline='middle';
        for(const [label,dx,dy] of [['N',-sy*31,cy*sp*31],['E',cy*31,sy*sp*31]]){
          sceneCtx.strokeStyle='#274b44';sceneCtx.lineWidth=2;sceneCtx.beginPath();sceneCtx.moveTo(compassX,compassY);sceneCtx.lineTo(compassX+dx,compassY+dy);sceneCtx.stroke();
          sceneCtx.fillStyle='#173a39';sceneCtx.fillText(label,compassX+dx*1.3,compassY+dy*1.3);
        }
        const [col,row]=observer,ground=displayElevation(col,row),base=project(col,row,ground);
        const top=project(col,row,ground+22);
        sceneCtx.strokeStyle='#a3461c';sceneCtx.lineWidth=3;sceneCtx.beginPath();sceneCtx.moveTo(base.x,base.y);sceneCtx.lineTo(top.x,top.y);sceneCtx.stroke();
        sceneCtx.fillStyle='#e66b2d';sceneCtx.strokeStyle='#fff';sceneCtx.lineWidth=3;sceneCtx.beginPath();sceneCtx.arc(top.x,top.y,8,0,Math.PI*2);sceneCtx.fill();sceneCtx.stroke();
      }
      scene.addEventListener('pointerdown',event=>{drag={x:event.clientX,y:event.clientY,shift:event.shiftKey};scene.setPointerCapture(event.pointerId);});
      scene.addEventListener('pointermove',event=>{if(!drag)return;const dx=event.clientX-drag.x,dy=event.clientY-drag.y;drag.x=event.clientX;drag.y=event.clientY;if(drag.shift){panX+=dx*scene.width/scene.clientWidth;panY+=dy*scene.height/scene.clientHeight;}else{yaw+=dx*.008;pitch=clamp(pitch+dy*.006,.15,1.45);}renderScene();});
      scene.addEventListener('pointerup',()=>{drag=null;});
      scene.addEventListener('pointercancel',()=>{drag=null;});
      scene.addEventListener('wheel',event=>{event.preventDefault();zoom=clamp(zoom*(event.deltaY>0?.9:1.1),.55,2.4);renderScene();},{passive:false});
      scene.addEventListener('keydown',event=>{if(event.key==='ArrowLeft')yaw-=.12;else if(event.key==='ArrowRight')yaw+=.12;else if(event.key==='ArrowUp')pitch=clamp(pitch-.1,.15,1.45);else if(event.key==='ArrowDown')pitch=clamp(pitch+.1,.15,1.45);else if(event.key==='+')zoom=clamp(zoom*1.1,.55,2.4);else if(event.key==='-')zoom=clamp(zoom*.9,.55,2.4);else return;event.preventDefault();renderScene();});
      $('viewshed3dReset').addEventListener('click',()=>{yaw=-.65;pitch=.83;zoom=1;panX=panY=0;renderScene();});
      function locate(lat, lng) {
        const x = clamp(Math.floor((lng-bounds[0][1])/(bounds[1][1]-bounds[0][1])*size),0,size-1);
        const y = clamp(Math.floor((lat-bounds[0][0])/(bounds[1][0]-bounds[0][0])*size),0,size-1);
        return [x,y];
      }
      function show(col, row) {
        const eye = z[row*size+col] + 1.7;
        const image = ctx.createImageData(size,size), pixels=image.data;
        let visible = 0;
        for(let y=0;y<size;y++) for(let x=0;x<size;x++) {
          const index=y*size+x, dx=x-col, dy=y-row;
          const steps=Math.ceil(Math.hypot(dx,dy));
          const target=z[index]+1.7;
          let seen=true;
          for(let step=1;step<steps;step++) {
            const sx=Math.round(col+dx*step/steps), sy=Math.round(row+dy*step/steps);
            const fraction=step/steps;
            if(z[sy*size+sx] > eye+(target-eye)*fraction) {seen=false;break;}
          }
          visibility[index]=seen?1:0;
          if(seen)visible++;
          const k=4*((size-1-y)*size+x);
          pixels[k]=seen?22:75; pixels[k+1]=seen?169:79;
          pixels[k+2]=seen?105:104; pixels[k+3]=seen?160:180;
        }
        ctx.putImageData(image,0,0);
        if(overlay)overlay.setUrl(canvas.toDataURL('image/png'));
        else overlay=L.imageOverlay(canvas.toDataURL('image/png'),bounds,{opacity:.75,interactive:false}).addTo(map);
        sceneFrame.bringToFront();
        const lat=bounds[0][0]+(row+.5)/size*(bounds[1][0]-bounds[0][0]);
        const lng=bounds[0][1]+(col+.5)/size*(bounds[1][1]-bounds[0][1]);
        if(marker)marker.setLatLng([lat,lng]);
        else marker=L.circleMarker([lat,lng],{radius:8,color:'#fff',weight:3,fillColor:'#d05d24',fillOpacity:1}).addTo(map);
        observer=[col,row];
        vertices.forEach(v=>{v.visible=visibility[v.row*size+v.col];});
        renderScene();
        $('viewshedStatus').textContent=`Observer at ${Math.round(data.grid.xmin+(col+.5)*5)} E, ${Math.round(data.grid.ymin+(row+.5)*5)} N · ${Math.round(visible/(size*size)*100)}% of sampled ground cells terrain-visible.`;
      }
      map.on('click',event=>{
        if(!sceneFrame.getBounds().contains(event.latlng))return;
        const [col,row]=locate(event.latlng.lat,event.latlng.lng);
        show(col,row);
      });
      show(Math.floor(size/2),Math.floor(size/2));
      $('derivativesTab').addEventListener('click',()=>setTimeout(()=>{map.invalidateSize();map.fitBounds(frame.getBounds().pad(.06));},0));
    } catch(error) { $('viewshedStatus').textContent=`Could not load the viewshed: ${error.message}`; }
  }

  async function startHydrology() {
    try {
      const response=await fetch('sooke-hydro-grid.json');
      if(!response.ok)throw Error('Sooke grid unavailable');
      const data=await response.json(), n=data.cols, total=n*data.rows;
      const lake=data.lake.map(Boolean), elevation=data.elevation_m;
      const receiver=new Int16Array(total).fill(-1), filled=new Float32Array(total);
      const visited=new Uint8Array(total), queue=[], order=[];
      // Priority-flood routing: lake and window-edge cells are possible exits.
      for(let i=0;i<total;i++) {
        const x=i%n,y=Math.floor(i/n);
        if(lake[i]||x===0||y===0||x===n-1||y===n-1){
          visited[i]=1;filled[i]=elevation[i];queue.push(i);
        }
      }
      while(queue.length){
        queue.sort((a,b)=>filled[b]-filled[a]);
        const i=queue.pop();order.push(i);
        const x=i%n,y=Math.floor(i/n);
        for(let oy=-1;oy<=1;oy++)for(let ox=-1;ox<=1;ox++){
          if(!ox&&!oy)continue;
          const xx=x+ox, yy=y+oy;
          if(xx<0||xx>=n||yy<0||yy>=n)continue;
          const j=yy*n+xx;
          if(visited[j])continue;
          visited[j]=1;receiver[j]=i;
          filled[j]=Math.max(elevation[j],filled[i]+.01);
          queue.push(j);
        }
      }
      const accumulation=new Uint16Array(total).fill(1);
      for(let k=order.length-1;k>=0;k--){const i=order[k],p=receiver[i];if(p>=0)accumulation[p]+=accumulation[i];}
      const basin=new Uint8Array(total), slope=new Float32Array(total), twi=new Float32Array(total);
      const cellX=460,cellY=690, cellWidth=Math.sqrt(cellX*cellY);
      for(let i=0;i<total;i++){
        let root=i;while(receiver[root]>=0)root=receiver[root];
        basin[i]=lake[root]?1:0;
        const x=i%n,y=Math.floor(i/n), east=elevation[y*n+Math.min(n-1,x+1)],west=elevation[y*n+Math.max(0,x-1)];
        const south=elevation[Math.min(n-1,y+1)*n+x],north=elevation[Math.max(0,y-1)*n+x];
        const gx=(east-west)/(x===0||x===n-1?cellX:2*cellX);
        const gy=(south-north)/(y===0||y===n-1?cellY:2*cellY);
        slope[i]=Math.atan(Math.hypot(gx,gy))*180/Math.PI;
        twi[i]=Math.log((accumulation[i]*cellWidth)/Math.tan(Math.max(.5,slope[i])*Math.PI/180));
      }
      const flow=$('flowMap'), wet=$('twiMap'), area=$('twiAreaMap'), slopeMap=$('twiSlopeMap');
      const fctx=flow.getContext('2d'),wctx=wet.getContext('2d'),actx=area.getContext('2d'),sctx=slopeMap.getContext('2d');
      const cell=flow.width/n;
      const minZ=Math.min(...elevation),maxZ=Math.max(...elevation);
      const values=twi.filter((_,i)=>!lake[i]).sort((a,b)=>a-b);
      const low=values[Math.floor(values.length*.05)],high=values[Math.floor(values.length*.95)];
      let selected=[],focus=0,revealed=false,flowStage=0;
      function shoreline(ctx){
        const [west,south,east,north]=data.bounds;
        ctx.strokeStyle='#206c99';ctx.lineWidth=1.6;
        for(const ring of data.shoreline){
          ctx.beginPath();
          ring.forEach(([lon,lat],index)=>{
            const x=(lon-west)/(east-west)*flow.width;
            const y=(north-lat)/(north-south)*flow.height;
            if(index)ctx.lineTo(x,y);else ctx.moveTo(x,y);
          });
          ctx.stroke();
        }
      }
      function paintFlow(){
        const useAccum=$('flowAccumulation').checked,arrows=$('flowDirections').checked,paths=$('flowChannels').checked,boundary=$('flowBasin').checked;
        const threshold=Number($('channelThreshold').value);
        $('channelThresholdValue').textContent=`${threshold} upstream cells`;
        for(let i=0;i<total;i++){
          const x=i%n,y=Math.floor(i/n);
          if(lake[i])fctx.fillStyle='#5ba9c4';
          else if(useAccum){const t=Math.log1p(accumulation[i])/Math.log1p(120);fctx.fillStyle=`hsl(${120+80*clamp(t,0,1)} 42% ${78-40*clamp(t,0,1)}%)`;}
          else {const t=(elevation[i]-minZ)/(maxZ-minZ);fctx.fillStyle=`hsl(${105-75*t} 30% ${82-36*t}%)`;}
          fctx.fillRect(x*cell,y*cell,cell+.4,cell+.4);
          fctx.strokeStyle='#ffffff55';fctx.lineWidth=.5;fctx.strokeRect(x*cell,y*cell,cell,cell);
        }
        for(let i=0;i<total;i++){
          const p=receiver[i];if(p<0||lake[i])continue;
          const x=(i%n+.5)*cell,y=(Math.floor(i/n)+.5)*cell;
          const tx=(p%n+.5)*cell,ty=(Math.floor(p/n)+.5)*cell;
          if(paths&&accumulation[i]-1>=threshold){fctx.strokeStyle='#1979b0';fctx.lineWidth=3.5;fctx.beginPath();fctx.moveTo(x,y);fctx.lineTo(tx,ty);fctx.stroke();}
          if(arrows){
            const angle=Math.atan2(ty-y,tx-x),tipX=x+7*Math.cos(angle),tipY=y+7*Math.sin(angle);
            fctx.strokeStyle='#354b46';fctx.lineWidth=1.2;
            fctx.beginPath();fctx.moveTo(x,y);fctx.lineTo(tipX,tipY);
            fctx.moveTo(tipX,tipY);fctx.lineTo(tipX-3*Math.cos(angle-.65),tipY-3*Math.sin(angle-.65));
            fctx.moveTo(tipX,tipY);fctx.lineTo(tipX-3*Math.cos(angle+.65),tipY-3*Math.sin(angle+.65));fctx.stroke();
          }
        }
        shoreline(fctx);
        if(boundary){
          fctx.strokeStyle='#e85a2b';fctx.lineWidth=3;
          for(let i=0;i<total;i++)if(basin[i]&&!lake[i]){
            const x=i%n,y=Math.floor(i/n),left=x*cell,top=y*cell,right=left+cell,bottom=top+cell;
            if(y===0||!basin[i-n]){fctx.beginPath();fctx.moveTo(left,top);fctx.lineTo(right,top);fctx.stroke();}
            if(y===n-1||!basin[i+n]){fctx.beginPath();fctx.moveTo(left,bottom);fctx.lineTo(right,bottom);fctx.stroke();}
            if(x===0||!basin[i-1]){fctx.beginPath();fctx.moveTo(left,top);fctx.lineTo(left,bottom);fctx.stroke();}
            if(x===n-1||!basin[i+1]){fctx.beginPath();fctx.moveTo(right,top);fctx.lineTo(right,bottom);fctx.stroke();}
          }
        }
      }
      function paintWet(){
        for(let i=0;i<total;i++){
          const x=i%n,y=Math.floor(i/n),t=clamp((twi[i]-low)/(high-low),0,1);
          const upstream=clamp(Math.log1p(accumulation[i]-1)/Math.log1p(120),0,1);
          const steepness=clamp(slope[i]/35,0,1);
          for(const [ctx,value,colour] of [[actx,upstream,`hsl(181 45% ${83-45*upstream}%)`],[sctx,steepness,`hsl(36 67% ${85-46*steepness}%)`],[wctx,t,`hsl(${49+137*t} ${45+12*t}% ${74-34*t}%)`]]){
            ctx.fillStyle=lake[i]?'#5ba9c4':colour;
            ctx.fillRect(x*cell,y*cell,cell+.4,cell+.4);
            ctx.strokeStyle='#ffffff44';ctx.lineWidth=.5;ctx.strokeRect(x*cell,y*cell,cell,cell);
          }
        }
        for(const ctx of [actx,sctx,wctx]){
          shoreline(ctx);
          selected.forEach((i,k)=>{
            const x=(i%n+.5)*cell,y=(Math.floor(i/n)+.5)*cell;
            ctx.fillStyle='#fff';ctx.strokeStyle=k?'#7f3083':'#d04d20';ctx.lineWidth=3;
            ctx.beginPath();ctx.arc(x,y,10,0,2*Math.PI);ctx.fill();ctx.stroke();
            ctx.fillStyle='#243d37';ctx.font='bold 13px system-ui';ctx.textAlign='center';ctx.textBaseline='middle';ctx.fillText(k?'B':'A',x,y);
          });
        }
      }
      function selectWet(i){
        if(lake[i]){$('wetnessStatus').textContent='Choose a land cell, not a reservoir cell.';return;}
        if(selected.length===2)selected=[];
        if(selected.includes(i))return;
        selected.push(i);revealed=false;
        document.querySelectorAll('input[name="wetnessGuess"]').forEach(input=>input.checked=false);
        $('revealWetness').disabled=true;
        $('wetnessStatus').textContent=selected.length===1?'Cell A selected. Choose cell B.':`A: ${accumulation[selected[0]]-1} upstream cells, ${slope[selected[0]].toFixed(1)}° slope. B: ${accumulation[selected[1]]-1} upstream cells, ${slope[selected[1]].toFixed(1)}° slope. Which should have higher wetness potential?`;
        paintWet();
      }
      function cellAt(event,canvas){const box=canvas.getBoundingClientRect();return clamp(Math.floor((event.clientY-box.top)/box.height*n),0,n-1)*n+clamp(Math.floor((event.clientX-box.left)/box.width*n),0,n-1);}
      flow.addEventListener('click',event=>{
        const i=cellAt(event,flow),route=lake[i]?'reservoir':basin[i]?'routes toward reservoir':'routes to the study-window edge';
        $('flowStatus').textContent=`Selected cell: elevation ${Math.round(elevation[i])} m · ${accumulation[i]-1} upstream cells · ${route}.`;
      });
      for(const canvas of [area,slopeMap])canvas.addEventListener('click',event=>selectWet(cellAt(event,canvas)));
      for(const canvas of [flow,area,slopeMap])canvas.addEventListener('keydown',event=>{
        const delta={ArrowLeft:-1,ArrowRight:1,ArrowUp:-n,ArrowDown:n}[event.key];
        if(delta!==undefined){event.preventDefault();focus=clamp(focus+delta,0,total-1);canvas.title=`Focused cell row ${Math.floor(focus/n)+1}, column ${focus%n+1}`;}
        if(event.key==='Enter'||event.key===' '){event.preventDefault();if(canvas!==flow)selectWet(focus);else $('flowStatus').textContent=`Focused cell: ${accumulation[focus]-1} upstream cells · ${basin[focus]?'routes toward reservoir':'routes elsewhere'}.`;}
      });
      ['flowDirections','flowAccumulation','flowChannels','flowBasin','channelThreshold'].forEach(id=>$(id).addEventListener('input',paintFlow));
      const stages=[
        {text:'Step 1 of 4 · Elevation: water starts on higher ground.',next:'Next step: flow direction →',layers:[]},
        {text:'Step 2 of 4 · Flow direction: each cell follows one downslope route.',next:'Next step: accumulation →',layers:['flowDirections']},
        {text:'Step 3 of 4 · Flow accumulation: upstream cells join into high-flow paths.',next:'Next step: drainage divide →',layers:['flowAccumulation','flowChannels']},
        {text:'Step 4 of 4 · Delineation: trace cells that drain to the reservoir.',next:'Start again: elevation ↺',layers:['flowAccumulation','flowChannels','flowBasin']}
      ];
      $('flowStep').addEventListener('click',()=>{flowStage=(flowStage+1)%stages.length;const stage=stages[flowStage];for(const id of ['flowDirections','flowAccumulation','flowChannels','flowBasin'])$(id).checked=stage.layers.includes(id);$('flowStepStatus').textContent=stage.text;$('flowStep').textContent=stage.next;paintFlow();});
      document.querySelectorAll('input[name="wetnessGuess"]').forEach(input=>input.addEventListener('change',()=>{$('revealWetness').disabled=selected.length!==2||revealed;}));
      $('resetWetness').addEventListener('click',()=>{selected=[];revealed=false;$('twiResult').hidden=true;$('revealWetness').disabled=true;document.querySelectorAll('input[name="wetnessGuess"]').forEach(input=>input.checked=false);$('wetnessStatus').textContent='Choose cell A, then cell B.';paintWet();});
      $('revealWetness').addEventListener('click',()=>{
        if(selected.length!==2||revealed)return;
        revealed=true;
        const [a,b]=selected,guess=document.querySelector('input[name="wetnessGuess"]:checked')?.value;
        const winner=twi[a]>=twi[b]?'A':'B';
        const detail=(i,label)=>`${label}: ${accumulation[i]-1} upstream cells, ${slope[i].toFixed(1)}° slope, TWI ${twi[i].toFixed(1)}`;
        $('wetnessStatus').textContent=`${guess===winner?'Prediction supported.':'Different from your prediction.'} ${detail(a,'A')}. ${detail(b,'B')}. ${winner} has the higher topographic wetness potential.`;
        $('twiResult').hidden=false;
        $('revealWetness').disabled=true;
      });
      paintFlow();paintWet();
      $('flowStatus').textContent=`${basin.reduce((sum,v,i)=>sum+(v&&!lake[i]?1:0),0)} land cells in this study window route toward the reservoir. Click a cell to inspect its path.`;
      if(typeof L!=='undefined'){
        const regional=L.map('sookeRegionalMap',{scrollWheelZoom:false});
        L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png',{maxZoom:17,attribution:'© OpenStreetMap contributors'}).addTo(regional);
        const box=L.rectangle([[data.bounds[1],data.bounds[0]],[data.bounds[3],data.bounds[2]]],{color:'#e85a2b',weight:2,fill:false}).addTo(regional);
        data.shoreline.forEach(ring=>L.polyline(ring.map(([lon,lat])=>[lat,lon]),{color:'#206c99',weight:1.5}).addTo(regional));
        regional.fitBounds(box.getBounds().pad(.45));
        try{
          const response=await fetch('sooke-river-watershed.geojson?v=crd-1');
          if(!response.ok)throw Error('boundary unavailable');
          const shape=await response.json();
          const mapped=L.geoJSON(shape,{style:{color:'#8c298f',weight:3,fillColor:'#b05cb2',fillOpacity:.13}}).addTo(regional);
          regional.fitBounds(mapped.getBounds().pad(.08));
          $('regionalBoundary').addEventListener('change',()=>{if($('regionalBoundary').checked)mapped.addTo(regional);else regional.removeLayer(mapped);});
        }catch(error){$('regionalBoundary').disabled=true;document.querySelector('.regional-map-block>p').textContent=`CRD mapped boundary unavailable: ${error.message}`;}
        $('derivativesTab').addEventListener('click',()=>setTimeout(()=>regional.invalidateSize(),0));
      }
    } catch(error){$('flowStatus').textContent=`Could not load hydrology: ${error.message}`;$('wetnessStatus').textContent='Wetness map unavailable.';}
  }
  startViewshed();
  startHydrology();
})();
