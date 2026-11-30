(() => {
  const $ = id => document.getElementById(id);
  const canvases = [$('cloudGround'), $('cloudSurface')];
  const status = $('cloudStatus');
  let data = null, loading = false, yaw = -.75, pitch = .62;
  let zoom = 1, density = .7, scheduled = false, selectedIndex = null;
  const clamp = (value, low, high) => Math.max(low, Math.min(high, value));

  function colour(z) {
    const t = clamp((z - 36) / 60, 0, 1);
    const stops = [[72, 194, 169], [149, 208, 123], [237, 190, 96], [241, 120, 91]];
    const at = t * 3, i = Math.min(2, Math.floor(at)), f = at - i;
    return `rgb(${stops[i].map((v, k) => Math.round(v + (stops[i + 1][k] - v) * f)).join(',')})`;
  }

  function project(point, cosY, sinY, cosP, sinP, scale, width, height) {
    const x = point[0] - 450, y = point[1] - 450, z = (point[2] - 37) * 4;
    const across = x * cosY - y * sinY;
    const depth = x * sinY + y * cosY;
    return {x: width / 2 + across * scale,
            y: height / 2 + 35 + (depth * sinP - z * cosP) * scale,
            depth: depth * cosP + z * sinP, z: point[2]};
  }

  function draw(canvas, points, gridPoints) {
    const ctx = canvas.getContext('2d'), width = canvas.width, height = canvas.height;
    const cosY = Math.cos(yaw), sinY = Math.sin(yaw);
    const cosP = Math.cos(pitch), sinP = Math.sin(pitch), scale = .52 * zoom;
    ctx.fillStyle = '#102c37'; ctx.fillRect(0, 0, width, height);
    const p = point => project(point, cosY, sinY, cosP, sinP, scale, width, height);
    ctx.strokeStyle = '#47727c88'; ctx.lineWidth = 1;
    const line = (a, b) => {const from=p(a), to=p(b);ctx.beginPath();ctx.moveTo(from.x,from.y);ctx.lineTo(to.x,to.y);ctx.stroke();};
    for(let m=0;m<=900;m+=100){line([m,0,37],[m,900,37]);line([0,m,37],[900,m,37]);}
    const visible = [];
    for(let i=0;i<points.length;i++){
      if(((Math.imul(i + 1, 2654435761) >>> 0) % 100) >= density * 100) continue;
      visible.push(p(points[i]));
    }
    visible.sort((a,b) => a.depth - b.depth);
    for(const point of visible){
      ctx.fillStyle = colour(point.z);
      ctx.fillRect(point.x - 1.25, point.y - 1.25, 2.5, 2.5);
    }
    if(selectedIndex !== null){
      const selected = p(gridPoints[selectedIndex]);
      ctx.beginPath();ctx.arc(selected.x, selected.y, 8, 0, Math.PI*2);
      ctx.strokeStyle = '#fff7bf';ctx.lineWidth = 3;ctx.stroke();
      ctx.beginPath();ctx.arc(selected.x, selected.y, 3, 0, Math.PI*2);
      ctx.fillStyle = '#fff7bf';ctx.fill();
    }
    ctx.fillStyle = '#d1e8e1';ctx.font = '600 17px DM Sans, sans-serif';
    ctx.fillText('UVic campus area · 900 × 900 m', 20, 29);
    ctx.fillStyle = '#a5c8c1';ctx.font = '13px DM Sans, sans-serif';
    ctx.fillText(`${visible.length.toLocaleString()} displayed points`, 20, height - 19);
  }

  function render() {
    scheduled = false;
    if(!data || $('cloudPanel').hidden) return;
    const mode = document.querySelector('input[name="cloudMode"]:checked').value;
    const ground = mode === 'raw' ? data.raw_ground : data.dtm;
    const surface = mode === 'raw' ? data.raw_first : data.dsm;
    draw(canvases[0], ground, data.dtm); draw(canvases[1], surface, data.dsm);
    $('cloudGroundCount').textContent = mode === 'raw'
      ? `${ground.length.toLocaleString()} sampled ground-classified returns from the source tile`
      : `${ground.length.toLocaleString()} 5 m terrain-height samples`;
    $('cloudSurfaceCount').textContent = mode === 'raw'
      ? `${surface.length.toLocaleString()} sampled first returns (ground and non-ground)`
      : `${surface.length.toLocaleString()} 5 m top-surface samples`;
  }
  function schedule() {if(!scheduled){scheduled = true;requestAnimationFrame(render);}}

  async function load() {
    if(data || loading) {schedule();return;}
    loading = true;
    try {
      const response = await fetch('uvic-cloud.json');
      if(!response.ok) throw Error(`HTTP ${response.status}`);
      data = await response.json();
      const s = data.source, grid = data.grid;
      status.textContent = `${s.point_count_crop.toLocaleString()} source returns in the campus-area crop · ${grid.ground_cells_observed.toLocaleString()} observed ground cells · ${s.year} survey`;
      schedule();
    } catch(error) {
      status.textContent = `The LiDAR sample could not be loaded (${error.message}). Please refresh the page.`;
      status.classList.add('error');
    } finally {loading = false;}
  }

  $('cloudTab').addEventListener('click', load);
  if(!$('cloudPanel').hidden) load();
  document.querySelectorAll('input[name="cloudMode"]').forEach(input => input.addEventListener('change', schedule));
  $('cloudDensity').addEventListener('input', event => {
    density = Number(event.target.value) / 100;
    $('cloudDensityLabel').textContent = event.target.value + '%'; schedule();
  });
  $('cloudZoom').addEventListener('input', event => {
    zoom = Number(event.target.value);
    $('cloudZoomLabel').textContent = zoom.toFixed(1) + '×'; schedule();
  });
  $('cloudReset').addEventListener('click', () => {
    yaw = -.75; pitch = .62; zoom = 1;
    $('cloudZoom').value = 1; $('cloudZoomLabel').textContent = '1.0×'; schedule();
  });
  for(const canvas of canvases) {
    let last = null, origin = null, moved = false;
    canvas.addEventListener('pointerdown', event => {last = [event.clientX,event.clientY];origin = last;moved = false;canvas.setPointerCapture(event.pointerId);});
    canvas.addEventListener('pointermove', event => {
      if(!last) return;
      if(Math.hypot(event.clientX-origin[0],event.clientY-origin[1])>5)moved=true;
      yaw += (event.clientX - last[0]) * .009;
      pitch = clamp(pitch + (event.clientY - last[1]) * .005, .18, 1.36);
      last = [event.clientX,event.clientY]; schedule();
    });
    for(const type of ['pointerup','pointercancel','lostpointercapture']) canvas.addEventListener(type, () => {last=null;});
    canvas.addEventListener('click', event => {
      if(!data || moved) return;
      const rect=canvas.getBoundingClientRect(),px=(event.clientX-rect.left)*canvas.width/rect.width;
      const py=(event.clientY-rect.top)*canvas.height/rect.height;
      const grid=canvas===canvases[0]?data.dtm:data.dsm;
      const cosY=Math.cos(yaw),sinY=Math.sin(yaw),cosP=Math.cos(pitch),sinP=Math.sin(pitch);
      let best=-1,distance=Infinity;
      for(let i=0;i<grid.length;i++){
        const p=project(grid[i],cosY,sinY,cosP,sinP,.52*zoom,canvas.width,canvas.height);
        const d=(p.x-px)**2+(p.y-py)**2;
        if(d<distance){best=i;distance=d;}
      }
      if(best<0 || distance>32**2)return;
      selectedIndex=best;
      const terrain=data.dtm[best],surface=data.dsm[best];
      $('cloudInspect').textContent=`Selected UTM ${Math.round(data.grid.xmin+terrain[0])} E, ${Math.round(data.grid.ymin+terrain[1])} N · DTM ${terrain[2].toFixed(1)} m · DSM ${surface[2].toFixed(1)} m · surface above ground ${(surface[2]-terrain[2]).toFixed(1)} m`;
      schedule();
    });
    canvas.addEventListener('keydown', event => {
      if(!['ArrowLeft','ArrowRight','ArrowUp','ArrowDown'].includes(event.key)) return;
      event.preventDefault();
      yaw += (event.key==='ArrowLeft' ? -.12 : event.key==='ArrowRight' ? .12 : 0);
      pitch = clamp(pitch + (event.key==='ArrowUp' ? -.08 : event.key==='ArrowDown' ? .08 : 0), .18, 1.36);
      schedule();
    });
  }
})();
