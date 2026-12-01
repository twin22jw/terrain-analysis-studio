(() => {
  const $ = id => document.getElementById(id);
  const n = 500, count = n * n;
  let map, ready = false, elev, slope, aspect, roughness, dx, dy, observed, selection = null;
  let mode = 'slope', minZ, maxZ, slopeMax, roughMax;
  const demCanvas = $('derivativeDem'), viewCanvas = $('derivativeView');
  const palette = {
    dem: [[24,88,102],[53,137,133],[151,190,129],[236,210,129],[160,108,73]],
    slope: [[237,246,228],[127,189,105],[231,209,86],[222,119,53],[143,50,38]],
    roughness: [[241,248,237],[180,211,147],[225,179,95],[190,93,66],[98,49,80]]
  };
  const aspectColors = [[224,69,64],[236,145,56],[237,215,78],[119,195,107],[65,190,178],[73,155,207],[94,101,198],[191,91,171]];
  const clamp = (value, low, high) => Math.max(low, Math.min(high, value));
  const direction = az => ['N','NE','E','SE','S','SW','W','NW'][Math.round(az / 45) % 8];
  const colour = (stops, t) => {
    const p = clamp(t,0,1) * (stops.length - 1), i = Math.min(stops.length - 2, Math.floor(p)), f = p - i;
    return stops[i].map((v,k) => Math.round(v * (1-f) + stops[i+1][k] * f));
  };
  function quantile(values, fraction) {
    const list = Array.from(values).filter(Number.isFinite).sort((a,b) => a-b);
    return list[Math.floor((list.length-1) * fraction)];
  }
  function smooth(input) {
    // 3 × 3 Gaussian kernel, applied before taking elevation differences.
    const out = new Float32Array(count), weights = [[1,2,1],[2,4,2],[1,2,1]];
    for (let y=0;y<n;y++) for (let x=0;x<n;x++) {
      let sum=0, weight=0;
      for (let j=-1;j<=1;j++) for (let i=-1;i<=1;i++) {
        const yy=clamp(y+j,0,n-1), xx=clamp(x+i,0,n-1), w=weights[j+1][i+1];
        sum += input[yy*n+xx]*w; weight+=w;
      }
      out[y*n+x]=sum/weight;
    }
    return out;
  }
  function derive() {
    const z=smooth(elev);
    slope=new Float32Array(count); aspect=new Float32Array(count);
    dx=new Float32Array(count); dy=new Float32Array(count); roughness=new Float32Array(count);
    for(let y=0;y<n;y++) for(let x=0;x<n;x++) {
      const k=y*n+x, w=z[y*n+Math.max(0,x-1)], e=z[y*n+Math.min(n-1,x+1)];
      const north=z[Math.max(0,y-1)*n+x], south=z[Math.min(n-1,y+1)*n+x];
      dx[k]=(e-w)/(x===0||x===n-1?1:2);
      dy[k]=(north-south)/(y===0||y===n-1?1:2);
      const g=Math.hypot(dx[k],dy[k]);
      slope[k]=Math.atan(g)*180/Math.PI;
      aspect[k]=g<0.01 ? -1 : (Math.atan2(-dx[k],-dy[k])*180/Math.PI+360)%360;
      let sum=0, sq=0, m=0;
      for(let j=-2;j<=2;j++) for(let i=-2;i<=2;i++) {
        const v=z[clamp(y+j,0,n-1)*n+clamp(x+i,0,n-1)];
        sum+=v; sq+=v*v; m++;
      }
      roughness[k]=Math.sqrt(Math.max(0,sq/m-(sum/m)**2));
    }
    minZ=Infinity; maxZ=-Infinity;
    for(const value of elev){if(value<minZ)minZ=value;if(value>maxZ)maxZ=value;}
    slopeMax=Math.max(15,Math.ceil(quantile(slope,.98)/5)*5);
    roughMax=Math.max(1,Math.ceil(quantile(roughness,.98)*2)/2);
  }
  function render(canvas,layer) {
    const ctx=canvas.getContext('2d'), image=ctx.createImageData(n,n), pixels=image.data;
    const az=Number($('hillshadeAzimuth').value)*Math.PI/180;
    const alt=Number($('hillshadeAltitude').value)*Math.PI/180;
    const saz=Math.sin(az)*Math.cos(alt), caz=Math.cos(az)*Math.cos(alt), salt=Math.sin(alt);
    for(let k=0;k<count;k++) {
      let c;
      if(layer==='dem') c=colour(palette.dem,(elev[k]-minZ)/(maxZ-minZ));
      else if(layer==='slope') c=colour(palette.slope,slope[k]/slopeMax);
      else if(layer==='roughness') c=colour(palette.roughness,roughness[k]/roughMax);
      else if(layer==='aspect') c=aspect[k]<0 ? [189,195,190] : aspectColors[Math.floor(((aspect[k]+22.5)%360)/45)];
      else {
        const brightness=clamp((salt-dx[k]*saz-dy[k]*caz)/Math.hypot(dx[k],dy[k],1),0,1);
        const v=Math.round(35+220*brightness);
        c=[v,v,v];
      }
      pixels[4*k]=c[0];pixels[4*k+1]=c[1];pixels[4*k+2]=c[2];pixels[4*k+3]=255;
    }
    ctx.putImageData(image,0,0);
    if(selection!==null) {
      const x=selection%n,y=Math.floor(selection/n);
      ctx.strokeStyle='#fff';ctx.lineWidth=3;ctx.beginPath();ctx.arc(x+.5,y+.5,7,0,Math.PI*2);ctx.stroke();
      ctx.strokeStyle='#183d40';ctx.lineWidth=1.5;ctx.beginPath();ctx.arc(x+.5,y+.5,8.5,0,Math.PI*2);ctx.stroke();
    }
  }
  const prompts={
    slope:'Where are the steep slopes? Compare the colour pattern with the elevation map, then click a valley or hillside cell.',
    aspect:'Which way does each slope face downhill? Compare opposite sides of a ridge. Grey means the gradient is too small to assign an aspect.',
    hillshade:'Turn the light around the compass and lower its altitude. Which ridges switch between light and shadow? The elevation map remains the same.',
    roughness:'Where does elevation vary most within a 5 m neighbourhood? How does that pattern compare with slope, especially around ridges and valleys?'
  };
  function legend() {
    const labels={slope:['0°',`${slopeMax}°`],roughness:['0 m',`${roughMax.toFixed(1)} m`],hillshade:['Shadow','Illuminated']};
    $('derivativeTitle').textContent=mode[0].toUpperCase()+mode.slice(1);
    $('derivativeUnit').textContent={slope:'Slope angle · degrees',aspect:'Downslope direction',hillshade:'Simulated light',roughness:'Local elevation SD · metres'}[mode];
    $('hillshadeControls').hidden=mode!=='hillshade';
    $('derivativePrompt').textContent=prompts[mode];
    $('derivativeView').setAttribute('aria-label',`${mode} of 1 metre LiDAR-derived terrain on Mount Tolmie`);
    const box=$('derivativeLegend');
    if(mode==='aspect') box.innerHTML='<div class="aspect-key">'+['N','NE','E','SE','S','SW','W','NW'].map((d,i)=>`<span><i style="background:rgb(${aspectColors[i].join(',')})"></i>${d}</span>`).join('')+'<span><i style="background:#bdc3be"></i>Flat</span></div>';
    else box.innerHTML=`<i class="${mode}-gradient"></i><span>${labels[mode][0]} → ${labels[mode][1]}</span>`;
  }
  function renderAll(){if(!ready)return;legend();render(demCanvas,'dem');render(viewCanvas,mode);}
  function inspect(k){
    selection=k; renderAll();
    const row=Math.floor(k/n),col=k%n;
    const a=aspect[k]<0?'flat':`${Math.round(aspect[k])}° ${direction(aspect[k])}`;
    $('derivativeInspect').textContent=`Selected cell · ${col+1} m east, ${n-row} m north of the southwest corner · elevation ${elev[k].toFixed(2)} m · slope ${slope[k].toFixed(1)}° · aspect ${a} · roughness ${roughness[k].toFixed(2)} m · ${observed[k]?'ground return observed':'interpolated cell'}.`;
  }
  function setupCanvas(canvas) {
    canvas.addEventListener('click',event=>{
      if(!ready)return;
      const box=canvas.getBoundingClientRect();
      const x=clamp(Math.floor((event.clientX-box.left)*n/box.width),0,n-1);
      const y=clamp(Math.floor((event.clientY-box.top)*n/box.height),0,n-1);
      inspect(y*n+x);
    });
    canvas.addEventListener('keydown',event=>{
      const delta={ArrowLeft:-1,ArrowRight:1,ArrowUp:-n,ArrowDown:n}[event.key];
      if(!ready||delta===undefined)return;
      event.preventDefault();inspect(clamp((selection??Math.floor(count/2))+delta,0,count-1));
    });
  }
  setupCanvas(demCanvas);setupCanvas(viewCanvas);
  document.querySelectorAll('input[name="derivativeMode"]').forEach(input=>input.addEventListener('change',()=>{mode=input.value;renderAll();}));
  const updateLight=()=>{
    const az=Number($('hillshadeAzimuth').value);
    const altitude=Number($('hillshadeAltitude').value);
    $('azimuthValue').textContent=`${az}° · ${direction(az)}`;
    $('altitudeValue').textContent=altitude+'°';
    const radians=az*Math.PI/180;
    const compassX=78+53*Math.sin(radians), compassY=96-53*Math.cos(radians);
    $('azimuthSun').setAttribute('cx',compassX);
    $('azimuthSun').setAttribute('cy',compassY);
    $('azimuthRay').setAttribute('x2',compassX);
    $('azimuthRay').setAttribute('y2',compassY);
    const angle=altitude*Math.PI/180;
    const sideX=241+56*Math.cos(angle), sideY=145-56*Math.sin(angle);
    $('altitudeSun').setAttribute('cx',sideX);
    $('altitudeSun').setAttribute('cy',sideY);
    $('altitudeRay').setAttribute('x2',sideX);
    $('altitudeRay').setAttribute('y2',sideY);
    renderAll();
  };
  $('hillshadeAzimuth').addEventListener('input',updateLight);
  $('hillshadeAltitude').addEventListener('input',updateLight);
  $('hillshadeReset').addEventListener('click',()=>{$('hillshadeAzimuth').value=315;$('hillshadeAltitude').value=45;updateLight();});
  updateLight();
  function setupMap(){
    if(typeof L==='undefined')return;
    map=L.map('derivativeContextMap',{scrollWheelZoom:false}).setView([48.4561,-123.3212],15);
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png',{maxZoom:19,attribution:'© OpenStreetMap contributors'}).addTo(map);
    const bounds=[[48.45388015,-123.32459281],[48.45839719,-123.31785865]];
    L.rectangle(bounds,{color:'#df702f',weight:3,fillColor:'#f4bb62',fillOpacity:.13}).addTo(map).bindPopup('1 m DEM classroom sample · 500 m × 500 m');
    L.marker([48.4561,-123.3243]).addTo(map).bindPopup('Mount Tolmie summit vicinity');
    map.fitBounds(bounds,{padding:[12,12]});
    $('derivativesTab').addEventListener('click',()=>setTimeout(()=>{map.invalidateSize();map.fitBounds(bounds,{padding:[12,12]});},0));
    if(!$('derivativesPanel').hidden) setTimeout(()=>map.invalidateSize(),0);
  }
  fetch('mount-tolmie-dem-1m.json.gz').then(r=>{
    if(!r.ok)throw Error('DEM file unavailable');
    if(typeof DecompressionStream==='undefined')throw Error('this browser cannot decompress the DEM');
    return new Response(r.body.pipeThrough(new DecompressionStream('gzip'))).json();
  }).then(data=>{
    if(data.size!==n||data.cell_size_metres!==1||data.elevation_metres.length!==count)throw Error('DEM dimensions are invalid');
    elev=Float32Array.from(data.elevation_metres);
    observed=new Uint8Array(count);
    for(let k=0;k<count;k++)observed[k]=(data.observed_mask[k>>3]>>(7-(k&7)))&1;
    derive();ready=true;renderAll();
    $('demLegend').textContent=`${minZ.toFixed(0)} m → ${maxZ.toFixed(0)} m`;
    $('derivativeStatus').textContent=`2019 LidarBC ground returns · 1 m cells · ${data.observed_cells.toLocaleString()} of 250,000 cells observed (${Math.round(100*data.observed_cells/count)}%); remaining cells interpolated.`;
    setupMap();
  }).catch(error=>{$('derivativeStatus').textContent=`Could not load the DEM: ${error.message}`;$('derivativeStatus').classList.add('error');});
})();
