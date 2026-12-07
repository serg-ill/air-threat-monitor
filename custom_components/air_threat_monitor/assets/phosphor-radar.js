const PERIOD = 7000;
const SIZE = 220;
const CENTER = SIZE / 2;
const RADIUS = 88;

export class PhosphorRadar extends HTMLElement {
  constructor() {
    super();
    this.attachShadow({mode: 'open'});
    this.shadowRoot.innerHTML = `<style>
      :host{display:block;width:100%;height:100%;color:#cae5d1}
      *{box-sizing:border-box}
      .scope{width:100%;height:100%;position:relative}
      .world{position:absolute;inset:0;transform:rotate(calc(0deg - var(--atm-compass-heading,0deg)));transition:transform .16s linear}
      canvas{position:absolute;width:100%;height:100%;inset:0}
      .beam{position:absolute;left:10%;top:10%;width:80%;height:80%;pointer-events:none}
      .echoes{position:absolute;inset:0;pointer-events:none}
      .echo{position:absolute;width:20px;height:20px;opacity:0}
      .direction{position:absolute;font:10px/1.2 Arial,sans-serif;color:#cae5d1;transform:translate(-50%,-50%) rotate(var(--atm-compass-heading,0deg));transition:transform .16s linear}
      .range{position:absolute;font:9px/1.2 Arial,sans-serif;color:#cae5d1;transform:rotate(var(--atm-compass-heading,0deg));transition:transform .16s linear}
      .scope{border-radius:50%;background:#0a1510}
      @media(prefers-reduced-motion:reduce){.world,.direction{transition:none}}
    </style><div class="scope" role="img"><div class="world"><canvas></canvas><img class="beam" alt="" draggable="false"><div class="echoes"></div></div></div>`;
    this._canvas = this.shadowRoot.querySelector('canvas');
    this._canvas.width = this._canvas.height = SIZE * 2;
    this._ctx = this._canvas.getContext('2d');
    this._ctx.scale(2, 2);
    this._beam = this.shadowRoot.querySelector('.beam');
    this._echoes = this.shadowRoot.querySelector('.echoes');
    this._world = this.shadowRoot.querySelector('.world');
    this._images = new Map();
    this._tracks = new Map();
    this._animations = [];
    this._visible = true;
    this._motion = matchMedia('(prefers-reduced-motion: reduce)');
    this._sync = () => this._syncMotion();
    this._rasterizeBeam();
    this._sweep = this._beam.animate([{transform:'rotate(0deg)'},{transform:'rotate(360deg)'}], {duration:PERIOD,iterations:Infinity,easing:'linear'});
    this._sweep.pause();
  }

  connectedCallback() {
    document.addEventListener('visibilitychange', this._sync);
    this._motion.addEventListener('change', this._sync);
    this._observer = new IntersectionObserver(entries => {
      this._visible = entries[0].isIntersecting;
      this._syncMotion();
    });
    this._observer.observe(this);
    this._syncMotion();
  }

  disconnectedCallback() {
    document.removeEventListener('visibilitychange', this._sync);
    this._motion.removeEventListener('change', this._sync);
    this._observer?.disconnect();
    this._syncMotion();
  }

  update(data) {
    if (this._context !== data.context) {
      this._tracks.clear();
      this._context = data.context;
      this._key = null;
    }
    this._data = data;
    const targets = data.targets.filter(t => t.status === 'active'
      && Number.isFinite(Number(t.bearing)) && Number.isFinite(Number(t.distance_km))
      && Number(t.distance_km) >= 0 && Number(t.distance_km) <= data.maxDistance)
      .sort((a,b) => a.distance_km - b.distance_km).slice(0,80);
    this._targets = targets;
    const now = Date.now(), tracks = new Map();
    for (const t of targets) {
      // A moving observer changes relative bearings even when the target is still.
      const points = (data.trackPositions === false ? [] : this._tracks.get(t.id) || []).filter(p => now - p.time < 1800000);
      const last = points.at(-1);
      if (!data.paused && (!last || last.distance !== t.distance_km || last.bearing !== t.bearing)) {
        points.push({distance:t.distance_km,bearing:t.bearing,time:now});
      }
      tracks.set(t.id,points.slice(-24));
    }
    this._tracks = tracks;
    const key = JSON.stringify([targets,data.maxDistance,data.accent,data.labels,data.paused,
      [...tracks].map(([id,points]) => [id,points.map(p => [p.distance,p.bearing])])]);
    if (this._key !== key) {
      this._key = key;
      for (const el of this.shadowRoot.querySelectorAll('.direction,.range')) el.remove();
      data.labels.forEach((label,i) => {
        const el = document.createElement('span');
        el.className = 'direction';el.textContent = label;
        const a = i * Math.PI / 2;
        el.style.left = `${50 + Math.sin(a) * 46}%`;
        el.style.top = `${50 - Math.cos(a) * 46}%`;
        this._world.append(el);
      });
      [.25,.5,.75].forEach(n => {
        const el=document.createElement('span');el.className='range';
        el.textContent=String(Math.round(data.maxDistance*n));
        el.style.left='52%';el.style.top=`${50-40*n}%`;this._world.append(el);
      });
      this.shadowRoot.querySelector('.scope').setAttribute('aria-label', `Radar: ${targets.length}, ${data.maxDistance} ${data.unit}`);
      this._paint();
    }
    this._syncMotion();
  }

  _syncMotion() {
    const run = this.isConnected && this._visible && !document.hidden && !this._motion.matches && !this._data?.paused;
    if (run && this._sweep.playState !== 'running') this._sweep.play();
    if (!run && this._sweep.playState !== 'paused') this._sweep.pause();
    for (const a of this._animations) {
      if (run && a.playState !== 'running') {
        a.play();
        if (this._sweep.startTime !== null) a.startTime = this._sweep.startTime;
        else a.currentTime = this._sweep.currentTime || 0;
      } else if (!run && a.playState !== 'paused') {
        a.pause();a.currentTime = this._sweep.currentTime || 0;
      }
    }
    this._beam.hidden = Boolean(this._data?.paused || this._motion.matches);
    this._echoes.hidden = this._beam.hidden;
  }

  _rasterizeBeam() {
    const canvas = document.createElement('canvas');canvas.width = canvas.height = 352;
    const c = canvas.getContext('2d');c.scale(2,2);
    for(let i=68;i>=0;i--) {
      const a=-i*.013;c.beginPath();c.moveTo(88,88);
      c.arc(88,88,88,a-Math.PI/2-.014,a-Math.PI/2);c.closePath();
      c.fillStyle=`rgba(90,255,128,${.002+.11*(1-i/68)**2})`;c.fill();
    }
    c.beginPath();c.moveTo(88,88);c.lineTo(88,0);c.strokeStyle='#8effac';c.lineWidth=1;c.shadowBlur=7;c.shadowColor='#4dff84';c.stroke();
    this._beam.src=canvas.toDataURL('image/png');
  }

  _point(bearing,distance) {
    const a=Number(bearing)*Math.PI/180,r=RADIUS*Number(distance)/this._data.maxDistance;
    return [CENTER+Math.sin(a)*r,CENTER-Math.cos(a)*r];
  }

  _image(url) {
    if (!url) return null;
    if (!this._images.has(url)) {
      const img=new Image();
      this._images.set(url,img);
      img.onload=()=>{if(this.isConnected)this._paint();};
      img.onerror=()=>{img.dataset.failed='true';};
      img.src=url;
      if(this._images.size>40) this._images.delete(this._images.keys().next().value);
    }
    const img=this._images.get(url);
    return img?.complete&&img.naturalWidth?img:null;
  }

  _paint() {
    if(!this._data)return;
    const c=this._ctx,x=CENTER,r=RADIUS,tau=Math.PI*2;
    c.clearRect(0,0,SIZE,SIZE);
    c.save();c.beginPath();c.arc(x,x,r,0,tau);c.clip();
    const fill=c.createRadialGradient(x,x,0,x,x,r);
    fill.addColorStop(0,'#0e2819');fill.addColorStop(1,'#08130c');c.fillStyle=fill;c.fillRect(0,0,SIZE,SIZE);
    c.lineWidth=.6;c.strokeStyle='#254a32';
    for(let i=x-r;i<x+r;i+=18){c.beginPath();c.moveTo(i,x-r);c.lineTo(i,x+r);c.moveTo(x-r,i);c.lineTo(x+r,i);c.stroke();}
    c.strokeStyle='#396447';
    for(const n of [.25,.5,.75,1]){c.beginPath();c.arc(x,x,r*n,0,tau);c.stroke();}
    for(let deg=0;deg<360;deg+=45){const a=deg*Math.PI/180;c.beginPath();c.moveTo(x,x);c.lineTo(x+Math.sin(a)*r,x-Math.cos(a)*r);c.stroke();}
    for(const t of this._targets){
      const pts=this._tracks.get(t.id)||[];
      if(pts.length<2)continue;
      c.strokeStyle='#83ba92';c.lineWidth=1;c.beginPath();
      pts.forEach((p,i)=>{const[a,b]=this._point(p.bearing,p.distance);i?c.lineTo(a,b):c.moveTo(a,b);});c.stroke();
    }
    c.restore();
    c.strokeStyle=this._data.accent;c.lineWidth=2;c.beginPath();c.arc(x,x,r+2,0,tau);c.stroke();
    for(let deg=0;deg<360;deg+=5){const a=deg*Math.PI/180;c.strokeStyle=deg%30===0?'#94ba9f':'#46674f';c.lineWidth=.8;c.beginPath();c.moveTo(x+Math.sin(a)*(r+4),x-Math.cos(a)*(r+4));c.lineTo(x+Math.sin(a)*(r+(deg%30===0?9:6)),x-Math.cos(a)*(r+(deg%30===0?9:6)));c.stroke();}
    for(const a of this._animations)a.cancel();this._animations=[];this._echoes.replaceChildren();
    for(const [index,t] of this._targets.entries()){
      const[px,py]=this._point(t.bearing,t.distance_km),img=this._image(t.image_url);
      const heading=t.heading!==null&&t.heading!==undefined&&t.icon_rotation!==null&&t.icon_rotation!==undefined&&Number.isFinite(Number(t.icon_rotation));
      const angle=heading?Number(t.icon_rotation)*Math.PI/180:0;
      c.save();c.translate(px,py);c.rotate(angle);
      if(img)c.drawImage(img,-8,-8,16,16);
      else{c.strokeStyle='#cae5d1';c.lineWidth=1.5;c.beginPath();c.moveTo(0,-6);c.lineTo(5,0);c.lineTo(0,6);c.lineTo(-5,0);c.closePath();c.stroke();}
      c.restore();
      if(!heading){c.strokeStyle='#cae5d1';c.setLineDash([2,2]);c.beginPath();c.arc(px,py,10,0,tau);c.stroke();c.setLineDash([]);}
      if(index===0){c.strokeStyle=this._data.accent;c.lineWidth=1.5;for(const[dx,dy]of[[-1,-1],[1,-1],[-1,1],[1,1]]){c.beginPath();c.moveTo(px+dx*12,py+dy*7);c.lineTo(px+dx*12,py+dy*12);c.lineTo(px+dx*7,py+dy*12);c.stroke();}}
      const sprite=document.createElement('canvas');sprite.width=sprite.height=64;sprite.className='echo';
      sprite.style.left=`${px/SIZE*100}%`;sprite.style.top=`${py/SIZE*100}%`;
      sprite.style.width=sprite.style.height=`${32/SIZE*100}%`;sprite.style.transform='translate(-50%,-50%)';
      const e=sprite.getContext('2d');e.scale(2,2);e.translate(16,16);e.rotate(angle);e.shadowBlur=6;e.shadowColor='#9fffb5';
      if(img)e.drawImage(img,-8,-8,16,16);else{e.fillStyle='#d4ffdf';e.beginPath();e.arc(0,0,4,0,tau);e.fill();}
      this._echoes.append(sprite);
      const phase=((Number(t.bearing)%360+360)%360)/360*PERIOD;
      const animation=sprite.animate([{opacity:1,offset:0},{opacity:.5,offset:.2},{opacity:0,offset:.7},{opacity:0,offset:.995},{opacity:1,offset:1}],{duration:PERIOD,iterations:Infinity,delay:phase,easing:'linear'});
      animation.pause();animation.currentTime=this._sweep.currentTime||0;this._animations.push(animation);
    }
    c.fillStyle='#e2ffe8';c.beginPath();c.arc(x,x,2,0,tau);c.fill();this._syncMotion();
  }
}
if(!customElements.get('air-threat-phosphor-scope'))customElements.define('air-threat-phosphor-scope',PhosphorRadar);
