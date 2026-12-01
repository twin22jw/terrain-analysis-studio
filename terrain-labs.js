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
      const cornettLatLng=[48.4641,-123.31275];
      const cornettCell=locate(...cornettLatLng);
      L.circleMarker(cornettLatLng,{radius:9,color:'#684c08',weight:2,fillColor:'#ffd65a',fillOpacity:1}).addTo(map).bindTooltip('Cornett Building · terrain target',{permanent:true,direction:'top'});
      function locate(lat, lng) {
        const x = clamp(Math.floor((lng-bounds[0][1])/(bounds[1][1]-bounds[0][1])*size),0,size-1);
        const y = clamp(Math.floor((lat-bounds[0][0])/(bounds[1][0]-bounds[0][0])*size),0,size-1);
        return [x,y];
      }
      function show(col, row) {
        const eye = z[row*size+col] + 1.7;
        const image = ctx.createImageData(size,size), pixels=image.data;
        let visible = 0;
        let cornettSeen=true;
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
          if(x===cornettCell[0]&&y===cornettCell[1])cornettSeen=seen;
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
        $('cornettMission').textContent=cornettSeen?'Cornett terrain target: visible from this observer. Try another location.':'Cornett terrain target: hidden by intervening ground. Mission found!';
      }
      map.on('click',event=>{
        if(!frame.getBounds().contains(event.latlng))return;
        const [col,row]=locate(event.latlng.lat,event.latlng.lng);
        show(col,row);
      });
      show(Math.floor(size/2),Math.floor(size/2));
      $('applicationsTab').addEventListener('click',()=>setTimeout(()=>{map.invalidateSize();map.fitBounds(frame.getBounds().pad(.06));},0));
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
      const basin=new Uint8Array(total);
      for(let i=0;i<total;i++){
        let root=i;while(receiver[root]>=0)root=receiver[root];
        basin[i]=lake[root]?1:0;
      }
      const flow=$('flowMap');
      const fctx=flow.getContext('2d');
      const cell=flow.width/n;
      const minZ=Math.min(...elevation),maxZ=Math.max(...elevation);
      let focus=0,flowStage=0;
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
      function cellAt(event,canvas){const box=canvas.getBoundingClientRect();return clamp(Math.floor((event.clientY-box.top)/box.height*n),0,n-1)*n+clamp(Math.floor((event.clientX-box.left)/box.width*n),0,n-1);}
      flow.addEventListener('click',event=>{
        const i=cellAt(event,flow),route=lake[i]?'reservoir':basin[i]?'routes toward reservoir':'routes to the study-window edge';
        $('flowStatus').textContent=`Selected cell: elevation ${Math.round(elevation[i])} m · ${accumulation[i]-1} upstream cells · ${route}.`;
      });
      flow.addEventListener('keydown',event=>{
        const delta={ArrowLeft:-1,ArrowRight:1,ArrowUp:-n,ArrowDown:n}[event.key];
        if(delta!==undefined){event.preventDefault();focus=clamp(focus+delta,0,total-1);flow.title=`Focused cell row ${Math.floor(focus/n)+1}, column ${focus%n+1}`;}
        if(event.key==='Enter'||event.key===' '){event.preventDefault();$('flowStatus').textContent=`Focused cell: ${accumulation[focus]-1} upstream cells · ${basin[focus]?'routes toward reservoir':'routes elsewhere'}.`;}
      });
      ['flowDirections','flowAccumulation','flowChannels','flowBasin','channelThreshold'].forEach(id=>$(id).addEventListener('input',paintFlow));
      const stages=[
        {text:'Step 1 of 4 · Elevation: water starts on higher ground.',next:'Next step: flow direction →',layers:[]},
        {text:'Step 2 of 4 · Flow direction: each cell follows one downslope route.',next:'Next step: accumulation →',layers:['flowDirections']},
        {text:'Step 3 of 4 · Flow accumulation: upstream cells join into high-flow paths.',next:'Next step: drainage divide →',layers:['flowAccumulation','flowChannels']},
        {text:'Step 4 of 4 · Delineation: trace cells that drain to the reservoir.',next:'Start again: elevation ↺',layers:['flowAccumulation','flowChannels','flowBasin']}
      ];
      $('flowStep').addEventListener('click',()=>{flowStage=(flowStage+1)%stages.length;const stage=stages[flowStage];for(const id of ['flowDirections','flowAccumulation','flowChannels','flowBasin'])$(id).checked=stage.layers.includes(id);$('flowStepStatus').textContent=stage.text;$('flowStep').textContent=stage.next;paintFlow();});
      paintFlow();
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
        $('applicationsTab').addEventListener('click',()=>setTimeout(()=>regional.invalidateSize(),0));
      }
    } catch(error){$('flowStatus').textContent=`Could not load hydrology: ${error.message}`;}
  }
  function startTwiCalculator(){
    const area=$('twiArea'),slope=$('twiSlope');
    function update(){
      const a=Number(area.value),degrees=Number(slope.value);
      const tangent=Math.tan(degrees*Math.PI/180),score=Math.log(a/tangent);
      $('twiAreaValue').textContent=`${a.toLocaleString()} m`;
      $('twiSlopeValue').textContent=`${degrees}°`;
      $('twiFormula').textContent=`TWI = ln(${a.toLocaleString()} ÷ tan(${degrees}°)) = ln(${a.toLocaleString()} ÷ ${tangent.toFixed(3)})`;
      $('twiScore').textContent=score.toFixed(2);
      $('twiNeedle').style.left=`${clamp((score-2)/10*100,1,99)}%`;
      const rise=175*Math.tan(degrees*Math.PI/180);
      $('twiTriangle').setAttribute('d',`M55 180 L230 ${180-rise} L230 180 Z`);
      $('twiAngle').textContent=`${degrees}°`;
      const drops=Math.max(1,Math.round(a/115));
      $('twiDrops').replaceChildren(...Array.from({length:drops},()=>document.createElement('span')));
    }
    area.addEventListener('input',update);
    slope.addEventListener('input',update);
    update();
  }
  startViewshed();
  startHydrology();
  startTwiCalculator();
})();
