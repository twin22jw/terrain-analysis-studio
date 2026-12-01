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
      const frame = L.rectangle(bounds, {color:'#da713a', weight:2, fill:false}).addTo(map);
      map.fitBounds(frame.getBounds().pad(.06));
      const canvas = document.createElement('canvas');
      canvas.width = canvas.height = size;
      const ctx = canvas.getContext('2d');
      let overlay, marker;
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
          if(seen)visible++;
          const k=4*((size-1-y)*size+x);
          pixels[k]=seen?22:75; pixels[k+1]=seen?169:79;
          pixels[k+2]=seen?105:104; pixels[k+3]=seen?160:180;
        }
        ctx.putImageData(image,0,0);
        if(overlay)overlay.setUrl(canvas.toDataURL('image/png'));
        else overlay=L.imageOverlay(canvas.toDataURL('image/png'),bounds,{opacity:.75,interactive:false}).addTo(map);
        const lat=bounds[0][0]+(row+.5)/size*(bounds[1][0]-bounds[0][0]);
        const lng=bounds[0][1]+(col+.5)/size*(bounds[1][1]-bounds[0][1]);
        if(marker)marker.setLatLng([lat,lng]);
        else marker=L.circleMarker([lat,lng],{radius:8,color:'#fff',weight:3,fillColor:'#d05d24',fillOpacity:1}).addTo(map);
        $('viewshedStatus').textContent=`Observer at ${Math.round(data.grid.xmin+(col+.5)*5)} E, ${Math.round(data.grid.ymin+(row+.5)*5)} N · ${Math.round(visible/(size*size)*100)}% of sampled ground cells terrain-visible.`;
      }
      map.on('click',event=>{
        if(!frame.getBounds().contains(event.latlng))return;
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
      const flow=$('flowMap'), wet=$('twiMap'), fctx=flow.getContext('2d'),wctx=wet.getContext('2d');
      const cell=flow.width/n;
      const minZ=Math.min(...elevation),maxZ=Math.max(...elevation);
      const values=twi.filter((_,i)=>!lake[i]).sort((a,b)=>a-b);
      const low=values[Math.floor(values.length*.05)],high=values[Math.floor(values.length*.95)];
      let selected=[],focus=0,revealed=false;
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
          wctx.fillStyle=lake[i]?'#5ba9c4':`hsl(${49+137*t} ${45+12*t}% ${74-34*t}%)`;
          wctx.fillRect(x*cell,y*cell,cell+.4,cell+.4);
          wctx.strokeStyle='#ffffff44';wctx.lineWidth=.5;wctx.strokeRect(x*cell,y*cell,cell,cell);
        }
        shoreline(wctx);
        selected.forEach((i,k)=>{
          const x=(i%n+.5)*cell,y=(Math.floor(i/n)+.5)*cell;
          wctx.fillStyle='#fff';wctx.strokeStyle=k?'#7f3083':'#d04d20';wctx.lineWidth=3;
          wctx.beginPath();wctx.arc(x,y,10,0,2*Math.PI);wctx.fill();wctx.stroke();
          wctx.fillStyle='#243d37';wctx.font='bold 13px system-ui';wctx.textAlign='center';wctx.textBaseline='middle';wctx.fillText(k?'B':'A',x,y);
        });
      }
      function selectWet(i){
        if(lake[i]){$('wetnessStatus').textContent='Choose a land cell, not a reservoir cell.';return;}
        if(selected.length===2)selected=[];
        if(selected.includes(i))return;
        selected.push(i);revealed=false;
        document.querySelectorAll('input[name="wetnessGuess"]').forEach(input=>input.checked=false);
        $('revealWetness').disabled=true;
        $('wetnessStatus').textContent=selected.length===1?'Cell A selected. Choose cell B.':'Cells A and B selected. Which should have higher potential wetness?';
        paintWet();
      }
      function cellAt(event,canvas){const box=canvas.getBoundingClientRect();return clamp(Math.floor((event.clientY-box.top)/box.height*n),0,n-1)*n+clamp(Math.floor((event.clientX-box.left)/box.width*n),0,n-1);}
      flow.addEventListener('click',event=>{
        const i=cellAt(event,flow),route=lake[i]?'reservoir':basin[i]?'routes toward reservoir':'routes to the study-window edge';
        $('flowStatus').textContent=`Selected cell: elevation ${Math.round(elevation[i])} m · ${accumulation[i]-1} upstream cells · ${route}.`;
      });
      wet.addEventListener('click',event=>selectWet(cellAt(event,wet)));
      for(const canvas of [flow,wet])canvas.addEventListener('keydown',event=>{
        const delta={ArrowLeft:-1,ArrowRight:1,ArrowUp:-n,ArrowDown:n}[event.key];
        if(delta!==undefined){event.preventDefault();focus=clamp(focus+delta,0,total-1);canvas.title=`Focused cell row ${Math.floor(focus/n)+1}, column ${focus%n+1}`;}
        if(event.key==='Enter'||event.key===' '){event.preventDefault();if(canvas===wet)selectWet(focus);else $('flowStatus').textContent=`Focused cell: ${accumulation[focus]-1} upstream cells · ${basin[focus]?'routes toward reservoir':'routes elsewhere'}.`;}
      });
      ['flowDirections','flowAccumulation','flowChannels','flowBasin','channelThreshold'].forEach(id=>$(id).addEventListener('input',paintFlow));
      document.querySelectorAll('input[name="wetnessGuess"]').forEach(input=>input.addEventListener('change',()=>{$('revealWetness').disabled=selected.length!==2||revealed;}));
      $('resetWetness').addEventListener('click',()=>{selected=[];revealed=false;$('revealWetness').disabled=true;document.querySelectorAll('input[name="wetnessGuess"]').forEach(input=>input.checked=false);$('wetnessStatus').textContent='Choose cell A, then cell B.';paintWet();});
      $('revealWetness').addEventListener('click',()=>{
        if(selected.length!==2||revealed)return;
        revealed=true;
        const [a,b]=selected,guess=document.querySelector('input[name="wetnessGuess"]:checked')?.value;
        const winner=twi[a]>=twi[b]?'A':'B';
        const detail=(i,label)=>`${label}: ${accumulation[i]-1} upstream cells, ${slope[i].toFixed(1)}° slope, TWI ${twi[i].toFixed(1)}`;
        $('wetnessStatus').textContent=`${guess===winner?'Prediction supported.':'Different from your prediction.'} ${detail(a,'A')}. ${detail(b,'B')}. ${winner} has the higher topographic wetness potential.`;
        $('revealWetness').disabled=true;
      });
      paintFlow();paintWet();
      $('flowStatus').textContent=`${basin.reduce((sum,v,i)=>sum+(v&&!lake[i]?1:0),0)} land cells in this study window route toward the reservoir. Click a cell to inspect its path.`;
    } catch(error){$('flowStatus').textContent=`Could not load hydrology: ${error.message}`;$('wetnessStatus').textContent='Wetness map unavailable.';}
  }
  startViewshed();
  startHydrology();
})();
