(() => {
  const $ = s => document.querySelector(s)
  const main = $('#fraction'), grid = $('#grid'), standalone = !document.querySelector('article')
  const records = inklingData['mathwriting-data']
  const choices = Array.from(grid.querySelectorAll('[data-slot]'))
  const $coords = $('#point-xyz'), $counter = $('#point-num'), play = $('#play')
  const $clock = $('#elapsed'), seek = $('#seek'), svg = $('#ink'), dot = $('#tip')
  const scroller = $('.point-list'), table = $('.ledger table')
  const reduce = matchMedia('(prefers-reduced-motion: reduce)')
  const svgNS = 'http://www.w3.org/2000/svg'
  const draw = (tag,attrs={}) => {
    const n=document.createElementNS(svgNS,tag)
    for (const [key,v] of Object.entries(attrs)) n.setAttribute(key,String(v))
    return n
  }
  const byTime = (t, unit=true) => t.toLocaleString('en-US')+(unit?' ms':'')
  const asFile = (link,content,mime,name) => {
    link.href='data:'+mime+';charset=utf-8,'+encodeURIComponent(content)
    link.download=name
  }
  function read(r) {
    if (r.traces) return r
    const parsed = new DOMParser().parseFromString(r.raw,'application/xml')
    const entries = name => Array.from(parsed.getElementsByTagNameNS('*',name))
    r.latex = entries('annotation').find(n=>n.getAttribute('type')==='label').textContent.trim()
    r.traces = entries('trace').map(n=>n.textContent.trim().split(',').map(v=>v.trim().split(/\s+/).map(Number)))
    return r
  }
  function bounds(points) {
    const xs=points.map(p=>p[0]), ys=points.map(p=>p[1])
    const x=Math.min(...xs), y=Math.min(...ys)
    const w=Math.max(...xs)-x, h=Math.max(...ys)-y
    return {x:x+w/2,y:y+h/2,w,h}
  }
  function swatch(points,scale) {
    const {x,y,w,h}=bounds(points)
    const k=Math.min(32/(w||1),23/(h||1),0.63*scale)
    const s=draw('svg',{viewBox:'0 0 38 30',width:38,height:30,'aria-hidden':'true'})
    if(w+h===0) s.append(draw('circle',{cx:19,cy:15,r:2.3,fill:'#284cc0'}))
    else s.append(draw('polyline',{
      points:points.map(p=>(19+(p[0]-x)*k).toFixed(3)+','+(15+(p[1]-y)*k).toFixed(3)).join(' '),
      fill:'none',stroke:'#284cc0','stroke-width':2.2,'stroke-linejoin':'round','stroke-linecap':'round'
    }))
    return s
  }
  let index=5, time=0, end=0, lines=[], samples=[], prev=null, playing=false
  let frame, origin=0, timer, observer, token=0, nextAction='', following=true
  function cancelAuto(){
    token++
    observer?.disconnect()
    clearTimeout(timer)
  }
  function button(){
    const mode=playing?'Pause':time===end?'Replay':'Play'
    if(mode===nextAction)return
    nextAction=mode
    play.dataset.mode=play.title=mode
    play.setAttribute('aria-label',mode+' handwriting')
  }
  function stop(){
    cancelAuto()
    playing=false
    cancelAnimationFrame(frame)
    button()
  }
  function follow(node){
    const h=scroller.clientHeight
    if(!h||scroller.scrollHeight<=h)return
    const r=node.getBoundingClientRect(), box=scroller.getBoundingClientRect()
    if(r.bottom>box.bottom-7 || r.top<box.top+7){
      scroller.scrollTop += r.top-box.top-h*0.38
    }
  }
  function paint(ms,track=true){
    time=Math.min(end,Math.max(0,Math.round(ms)))
    let lo=0,hi=samples.length
    while(lo+1<hi){const mid=(lo+hi)>>1;if(samples[mid].t<=time)lo=mid;else hi=mid}
    const p=samples[lo], next=samples[lo+1]
    const lifted=next && next.stroke!==p.stroke && time>p.t
    const between=next && next.stroke===p.stroke && time>p.t
    const f=between?(time-p.t)/(next.t-p.t):0
    const x=between?p.x+(next.x-p.x)*f:p.x
    const y=between?p.y+(next.y-p.y)*f:p.y
    for(const line of lines){
      let shape=''
      if(line.last<=time) shape=line.full
      else if(line.first<=time){
        shape=line.coords.slice(0,lo-line.start+1).join(' ')
        if(between)shape+=' '+x+','+y
      }
      if(line.visible!==shape){
        line.ink.setAttribute('points',shape)
        line.visible=shape
      }
    }
    dot.setAttribute('cx',x)
    dot.setAttribute('cy',y)
    dot.setAttribute('visibility',lifted?'hidden':'visible')
    seek.value=time
    seek.style.setProperty('--progress',(time/end*100)+'%')
    $clock.textContent=byTime(time)
    if(prev!==p){
      if(prev){
        prev.node.classList.remove('current')
        prev.node.removeAttribute('aria-current')
        prev.node.tabIndex=-1
        prev.row.classList.remove('selected')
      }
      p.node.classList.add('current')
      p.node.setAttribute('aria-current','true')
      p.node.tabIndex=0
      p.row.classList.add('selected')
      prev=p
      if(track && following)follow(p.node)
    }
    $counter.textContent=lifted?'Pen lifted':'Point '+(lo+1)+' of '+samples.length
    $coords.textContent=lifted?'Next stroke at '+next.t+' ms':'('+p.x+', '+p.y+', '+p.t+')'
    seek.setAttribute('aria-valuetext',$clock.textContent+', '+$counter.textContent+', stroke '+(p.stroke+1)+', '+$coords.textContent)
    button()
  }
  function tick(now){
    if(!playing)return
    paint(now-origin)
    if(time>=end)stop()
    else frame=requestAnimationFrame(tick)
  }
  function run(){
    cancelAuto()
    if(playing)return
    following=true
    if(time>=end){scroller.scrollTop=0;paint(0)}
    if(prev)follow(prev.node)
    playing=true
    origin=performance.now()-time
    button()
    frame=requestAnimationFrame(tick)
  }
  function jump(t,track=true){
    stop()
    following=true
    const i=samples.findIndex(p=>p.t>=t)
    if(i>0 && samples[i].stroke===samples[i-1].stroke){
      const a=samples[i-1].t,b=samples[i].t
      t=t-a<=b-t?a:b
    }
    paint(t,track)
  }
  function auto(delay){
    cancelAuto()
    if(reduce.matches||document.hidden)return
    const step=token
    const start=()=>{
      if(token!==step)return
      clearTimeout(timer)
      timer=setTimeout(()=>{if(step===token&&!document.hidden)run()},delay)
    }
    if(!('IntersectionObserver' in window)){if(delay<600) start();return}
    observer=new IntersectionObserver(events=>{
      if(step!==token)return
      for(const evt of events){
        clearTimeout(timer)
        if(evt.intersectionRatio>=.75)start()
      }
    },{threshold:[0,.75]})
    observer.observe($('.paper'))
  }
  // Decode the assistant's exact text on the grid used for training.
  // This drawing is separate from the timed InkML player above.
  function explainTarget(code){
    const sheet=$('#encoded-ink'), steps=$('#pen-moves')
    const group=code.parentElement
    const ink=code.textContent.split('\n').map(line=>line.match(/[0-9]{6}/g))
    const points=[], content=document.createDocumentFragment()
    const move=(digits,action,active)=>{
      const row=document.createElement('div')
      row.className='pen-move'+(active?' active':'')
      const raw=document.createElement('code')
      const coords=document.createElement('code')
      const axis=(k,number)=>{
        const node=document.createElement('span')
        node.className=k?'axis-y':'axis-x'
        node.textContent=number
        return node
      }
      const x=digits.slice(0,3),y=digits.slice(3)
      raw.append(axis(0,x),axis(1,y))
      coords.append('(',axis(0,+x),', ',axis(1,+y),')')
      const copy=document.createElement('span')
      copy.append(action+' ',coords)
      row.append(raw,copy)
      steps.append(row)
    }
    sheet.replaceChildren()
    const strokes=ink.map((line,s)=>{
      if(s)content.append('\n')
      const stroke=line.map((digits,k)=>{
        const x=+digits.slice(0,3),y=+digits.slice(3)
        const node=document.createElement('span')
        node.className='pen-point'
        node.setAttribute('role','button')
        node.tabIndex=-1
        node.dataset.pos=points.length
        node.setAttribute('aria-label','Stroke '+(s+1)+', point '+(k+1)+' of '+line.length+'. '+digits+'. '+(k?'Draw to':'Start at')+' x '+x+', y '+y+'.')
        node.textContent=digits
        content.append(node)
        points.push({node,x,y,s,k,digits})
        return [x,y]
      })
      const shape=stroke.length===1 ? draw('circle',{cx:stroke[0][0],cy:stroke[0][1],r:1}) :
        draw('polyline',{points:stroke.map(p=>p.join(',')).join(' ')})
      sheet.append(shape)
      return shape
    })
    const b=bounds(points.map(p=>[p.x,p.y]))
    const width=Math.max(b.w,b.h*2,1)*1.16
    sheet.setAttribute('viewBox',[b.x-width/2,b.y-width/4,width,width/2].join(' '))
    const marker=draw('circle',{class:'target-dot',r:width*.022,'stroke-width':width*.009})
    sheet.append(marker)
    let current
    function show(idx){
      const p=points[idx]
      if(!p||current===p)return
      if(current){
        current.node.tabIndex=-1
        current.node.removeAttribute('aria-current')
        current.node.textContent=current.digits
        strokes[current.s].removeAttribute('class')
      }
      current=p
      const {s,k,node,x,y,digits}=p
      const line=ink[s]
      node.tabIndex=0
      node.setAttribute('aria-current','true')
      const [first,second]=[document.createElement('span'),document.createElement('span')]
      first.className='axis-x'
      second.className='axis-y'
      first.textContent=digits.slice(0,3)
      second.textContent=digits.slice(3)
      node.replaceChildren(first,second)
      strokes[s].setAttribute('class','target-stroke')
      sheet.insertBefore(strokes[s],marker)
      marker.setAttribute('cx',x)
      marker.setAttribute('cy',y)
      const label='Stroke '+(s+1)+' of '+ink.length+' · Point '+(k+1)+' of '+line.length
      sheet.setAttribute('aria-label','Drawing from the training target. '+label+' marked at ('+x+', '+y+').')
      $('#pen-index').textContent=label
      steps.replaceChildren()
      if(k>0)move(line[k-1],k===1?'Start at':'From',false)
      move(digits,k?'Draw to':'Start at',true)
      if(k===0&&line.length>1)move(line[1],'Draw to',false)
      if(line.length===1){
        const dot=document.createElement('div')
        dot.className='single-dot'
        dot.textContent='Lift the pen here.'
        steps.append(dot)
      }
    }
    code.replaceChildren(content)
    group.removeAttribute('tabindex')
    group.classList.add('target-lines')
    group.setAttribute('role','group')
    group.setAttribute('aria-describedby','target-help')
    // Use a single tab stop, even for long formulas.
    code.onclick=e=>{
      const item=e.target.closest('.pen-point')
      if(!item||!window.getSelection().isCollapsed)return
      show(+item.dataset.pos)
      item.focus({preventScroll:true})
    }
    code.onkeydown=e=>{
      const item=e.target.closest('.pen-point')
      if(!item)return
      const i=+item.dataset.pos
      const {s,k}=points[i]
      const dest={ArrowLeft:i-1,ArrowRight:i+1,
        ArrowUp:s?i-k-ink[s-1].length+Math.min(k,ink[s-1].length-1):0,
        ArrowDown:s+1<ink.length?i-k+ink[s].length+Math.min(k,ink[s+1].length-1):points.length-1,
        Home:0,End:points.length-1,Enter:i,' ':i}
      if(!Object.hasOwn(dest,e.key))return
      e.preventDefault()
      show(dest[e.key])
      current.node.focus({preventScroll:true})
      current.node.scrollIntoView?.({block:'nearest',inline:'nearest',behavior:'instant'})
    }
    show(0)
    const orig=$('#recorded-ink'),vertices=$('#kept-vertices')
    const before=records[index].traces
    const ob=bounds(before.flat())
    const ow=Math.max(ob.w,ob.h*2,1)*1.16
    orig.setAttribute('viewBox',[ob.x-ow/2,ob.y-ow/4,ow,ow/2].join(' '))
    orig.setAttribute('aria-label','Original recording with '+samples.length+' points.')
    orig.replaceChildren()
    for(const stroke of before){
      orig.append(draw('polyline',{points:stroke.map(([x,y])=>x+','+y).join(' ')}))
      for(const [cx,cy] of stroke)orig.append(draw('circle',{cx,cy,r:ow*.0105}))
    }
    vertices.setAttribute('viewBox',sheet.getAttribute('viewBox'))
    vertices.replaceChildren(...points.map(p=>draw('circle',{cx:p.x,cy:p.y,r:width*.0105})))
    $('#n-original').textContent=samples.length+' recorded points'
    $('#n-kept').textContent=points.length+' retained points'
    $('#ink-count').textContent=ink.length+' strokes · '+(2*points.length+ink.length-1)+' ink tokens'
    $('#kept-count').textContent=' · '+points.length+' of '+samples.length+' points kept'
    if($('#static-example'))$('#static-example').hidden=true
    $('#target-key').hidden=false
    $('#target-help').hidden=false
  }
  function build(r){
    lines=[]
    samples=[]
    prev=null
    const b=bounds(r.traces.flat())
    const w=Math.max(b.w/0.817,b.h/0.484,1),h=w*.62
    const layer=svg.querySelector('g')
    svg.setAttribute('viewBox',[b.x-w/2,b.y-h/2,w,h].join(' '))
    layer.setAttribute('stroke-width',w*7/600)
    layer.replaceChildren()
    dot.setAttribute('r',w/60)
    dot.setAttribute('stroke-width',w/300)
    const body=document.createDocumentFragment()
    let longest=0
    for(const [stroke,path] of r.traces.entries()){
      const row=document.createElement('tr')
      const head=document.createElement('th')
      head.scope='row'
      head.setAttribute('aria-label','Stroke '+(stroke+1))
      head.append(swatch(path,600/w))
      const cell=document.createElement('td')
      const tuples=document.createElement('div')
      tuples.className='tuples'
      const pen=draw('polyline')
      layer.append(pen)
      const coords=path.map(([x,y])=>x+','+y)
      lines.push({start:samples.length,coords,ink:pen,first:path[0][2],last:path.at(-1)[2],full:coords.join(' ')})
      for(const [x,y,t] of path){
        const node=document.createElement('button')
        node.type='button'
        node.className='pt'
        node.tabIndex=-1
        const i=samples.length
        node.dataset.index=i
        node.textContent='('+x+','+y+','+t+')'
        node.title='Point '+(i+1)+' · Stroke '+(stroke+1)+' · '+t+' ms'
        node.setAttribute('aria-label','Point '+(i+1)+', x '+x+', y '+y+', '+t+' milliseconds')
        longest=Math.max(longest,node.textContent.length)
        samples.push({x,y,t,index:i,stroke,node,row})
        tuples.append(node)
      }
      cell.append(tuples)
      row.append(head,cell)
      body.append(row)
    }
    table.querySelector('tbody').replaceChildren(body)
    table.classList.toggle('decimals',longest>15)
    table.style.setProperty('--tuple-width',(longest*.955).toFixed(2)+'ch')
    end=samples.at(-1).t
    seek.max=end
    $('.label code').textContent=r.latex
    $('.label code').classList.toggle('long-label',r.latex.length>21)
    $('.ledger-label span').textContent=lines.length+' strokes'
    $('#total-points').textContent=samples.length+' points'
    svg.setAttribute('aria-label','Handwritten '+r.latex+', '+lines.length+' strokes, '+end+' milliseconds.')
    table.setAttribute('aria-label',samples.length+' points grouped by stroke. The third number is elapsed time in milliseconds.')
    const xml=$('#raw-inkml')
    xml.open=false
    xml.querySelector('pre').textContent=r.raw
    const original=xml.querySelector('a')
    asFile(original,r.raw,'application/inkml+xml',r.id+'.inkml')
    original.textContent='Download '+r.id+'.inkml ↓'
    asFile($('.training'),JSON.stringify(r.row,null,2)+'\n','application/json',r.id+'-training.json')
    const details=$('#writing-example')
    details.open=false
    details.querySelectorAll('pre code').forEach((e,k)=>{e.textContent=r.row.messages[k].content;e.parentElement.scrollLeft=0})
    const passage=$('#sft-first-points')
    if(passage){
      const first=r.row.messages[1].content.slice(0,12)
      const coord=off=>'('+Number(first.slice(off,off+3))+', '+Number(first.slice(off+3,off+6))+')'
      const number=records.indexOf(r)+1
      passage.querySelector('[data-recording]').textContent=r.id==='447b4b2a813f4773'?'the fraction':'recording '+number
      passage.querySelector('[data-ink=xy]').textContent=first
      passage.querySelector('[data-ink=from]').textContent=coord(0)
      passage.querySelector('[data-ink=to]').textContent=coord(6)
    }
    explainTarget(details.querySelector('.message:last-child pre code'))
    scroller.scrollTop=0
    following=true
    paint(end,false)
  }
  function position(el,block='start'){
    el.scrollIntoView?.({behavior:reduce.matches?'instant':'smooth',block})
  }
  let internalHash=''
  function hashTo(h){
    if(location.hash===h)return
    try{history.replaceState(null,'',h)}
    catch{
      // Some viewers don't allow history edits on a local file.
      internalHash=h
      location.replace(h)
    }
  }
  function choose(n,how='step'){
    const previousTop=main.getBoundingClientRect().top
    stop()
    index=(n+records.length)%records.length
    const rec=read(records[index])
    choices.forEach((button,i)=>{
      button.setAttribute('aria-pressed',String(index===i))
      button.tabIndex=index===i?0:-1
    })
    $('#which').textContent=(index+1)+' of '+records.length
    $('#sample-status').textContent='Example '+(index+1)+' of '+records.length+', '+rec.latex
    if(standalone)grid.hidden=true
    build(rec)
    describe(rec)
    if(how!=='init'){
      hashTo('#sample-'+(index+1))
      if(how==='grid'||how==='link'){
        main.focus({preventScroll:true})
        position(main)
      } else {
        const top=main.getBoundingClientRect().top
        // Keep the controls stationary when a new inline LaTeX label wraps differently.
        if(previousTop < -10 || previousTop>window.innerHeight/2)position(main)
        else if(Math.abs(top-previousTop)>1)window.scrollBy({top:top-previousTop,behavior:'instant'})
      }
    }
    auto(how==='init'?650:420)
  }
  function showGrid(){
    stop()
    if(standalone)grid.hidden=false
    hashTo('#grid')
    choices.forEach((b,i)=>{b.tabIndex=i===index?0:-1})
    choices[index].focus({preventScroll:true})
    position(grid)
  }
  play.addEventListener('click',()=>playing?jump(time):run())
  seek.addEventListener('input',()=>jump(Number(seek.value)))
  seek.addEventListener('focus',cancelAuto)
  seek.addEventListener('pointerdown',()=>jump(time))
  seek.addEventListener('keydown',e=>{
    if(e.key===' '||e.key==='Enter'){
      e.preventDefault()
      if(!e.repeat)play.click()
      return
    }
    const right=['ArrowUp','ArrowRight'].includes(e.key)
    const left=['ArrowDown','ArrowLeft'].includes(e.key)
    if(right||left){
      e.preventDefault()
      const i=prev.index+(right?1:time>prev.t?0:-1)
      jump(samples[Math.max(0,Math.min(i,samples.length-1))].t)
    }
  })
  table.addEventListener('focusin',cancelAuto)
  table.addEventListener('click',e=>{
    const el=e.target.closest('.pt')
    if(el)jump(samples[+el.dataset.index].t,false)
  })
  table.addEventListener('keydown',e=>{
    const el=e.target.closest('.pt')
    if(!el)return
    const i=+el.dataset.index
    const targets={ArrowLeft:i-1,ArrowRight:i+1,ArrowUp:i-1,ArrowDown:i+1,Home:0,End:samples.length-1}
    if(!Object.hasOwn(targets,e.key))return
    e.preventDefault()
    const p=samples[Math.min(samples.length-1,Math.max(0,targets[e.key]))]
    jump(p.t)
    p.node.focus({preventScroll:true})
  })
  for(const type of ['wheel','touchstart','pointerdown']){
    scroller.addEventListener(type,()=>{following=false;cancelAuto()},{passive:true})
  }
  choices.forEach((btn,i)=>{
    btn.addEventListener('click',()=>choose(i,'grid'))
    btn.addEventListener('keydown',e=>{
      const targets={ArrowLeft:i-1,ArrowRight:i+1,ArrowUp:i-4,ArrowDown:i+4,Home:0,End:choices.length-1}
      if(!Object.hasOwn(targets,e.key))return
      e.preventDefault()
      const dest=choices[(targets[e.key]+choices.length)%choices.length]
      btn.tabIndex=-1
      dest.tabIndex=0
      dest.focus()
    })
  })
  $('#all-samples').addEventListener('click',showGrid)
  $('#prior').addEventListener('click',()=>choose(index-1))
  $('#next').addEventListener('click',()=>choose(index+1))
  $('#sample-nav').addEventListener('keydown',e=>{
    if(!['ArrowLeft','ArrowRight'].includes(e.key))return
    e.preventDefault()
    choose(index+(e.key==='ArrowRight'?1:-1))
  })
  $('#controls').hidden=false
  $('#sample-nav').hidden=false
  $('.grid-buttons').hidden=false
  $('.grid-hint').hidden=false
  document.addEventListener('visibilitychange',()=>{if(document.hidden)stop()})
  reduce.addEventListener?.('change',()=>{if(reduce.matches)jump(end)})
  const fromHash=()=>{
    const v=/^#sample-(\d+)$/.exec(location.hash)
    return v&&Number(v[1])>0&&Number(v[1])<=records.length ? Number(v[1])-1 : -1
  }
  function moment(n,ms){
    if(n!==index)choose(n,'init')
    jump(ms)
    hashTo('#sample-'+(n+1)+'-at-'+time)
    main.focus({preventScroll:true})
    position(main)
  }
  function replayLink(id,hash,visit){
    const link=$(id)
    if(!link)return
    link.href=hash
    link.addEventListener('click',e=>{
      if(e.altKey||e.metaKey||e.ctrlKey||e.shiftKey)return
      e.preventDefault()
      visit()
    })
  }
  // Each cue picks a recorded pen-down by stroke number, counting from one.
  const cues=[
    ['the fraction in the top left','Where did the writer pause for almost four seconds?',6,'The writer paused after the plus sign. The last 1 in the denominator starts ','.'],
    ['the matrix in the top row','Did the writer put down both parentheses before filling in the numbers?',9,'They started with the left parenthesis, filled in the numbers by column and started the right parenthesis ','.'],
    ['the square root of 17','Did the writer draw the square root sign first?',4,'The writer started the 7, drew the square root sign ',' and then went back to finish the 7.'],
    ['the integral in the top row','Which limit did the writer add first, 0 or ∞?',3,'They wrote ∞ above the integral, then moved down to start the 0 ','.'],
    ['the sine in the second row','How many strokes did the writer use for π?',4,'Two. The writer drew both legs in one stroke and started the top bar ','.'],
    null, // Use the fraction question and answer from the Markdown source.
    ['the product in the second row','How many strokes did the writer use for the big ∏?',4,'Just one. It starts ',' and goes up the left side, across the top and down the right.'],
    ['the nested square roots','Which square root sign came first?',9,'The writer drew the outer one first. The smaller one starts ','.'],
    ['the binomial coefficient','When did the writer add the parentheses?',5,'Both entries are in place when the writer starts the left parenthesis ','.'],
    ['the formula for T','When did the writer draw the square root sign?',9,'The writer started the square root sign ',', then fit the fraction underneath it.'],
    ['the expression with two copies of dy','Did the writer draw the fraction bar before writing the second dy?',7,'Both copies of dy are on the page when the fraction bar starts ','.'],
    ['the matrix in the third row','Did the writer begin with the brackets or the numbers?',5,'All four numbers are in place when the writer starts the left bracket ','.'],
    ['the sum in the fourth row','When did the writer fill in the limits of the sum?',7,'They got all the way to the 0 on the right, then went back ',' to start the lower limit.'],
    ['the expression with ∉','When does ∈ turn into ∉?',5,'The writer starts the diagonal stroke ', ', just before moving on to Q.'],
    ['the square root of a fraction','Which long horizontal line came first?',6,'The writer drew the square root sign, wrote the numerator and started the fraction bar ','.'],
    ['the equation starting with x²','When did the writer go back to the exponent?',6,'After the plus sign, the pen moves back to the 2 ',' for one more stroke.'],
    ['the cubed fraction','Did the writer draw the parentheses together?',7,'The left parenthesis was the first stroke. The right one starts ', ', just before the exponent.'],
    ['the integral in the bottom row','Which limit did the writer add first, 0 or x?',10,'They wrote the 0 first. The x above the integral starts ','.'],
    ['the ratio in the bottom row','When did the writer add the subscript P?',7,'The P is already in place when the writer starts the fraction bar ','.'],
    ['the product in the bottom right','Which part of the ∏ came last?',6,'Both vertical strokes are on the page when the writer starts the top bar ','.']
  ]
  const question=$('#example'),answer=$('#bar-answer')
  const baseQuestion=question?.cloneNode(true),baseAnswer=answer?.cloneNode(true)
  function describe(r){
    if(!question&&!answer)return
    const cue=cues[index]
    if(!cue){
      question?.replaceChildren(...baseQuestion.cloneNode(true).childNodes)
      answer?.replaceChildren(...baseAnswer.cloneNode(true).childNodes)
    }else{
      const [name,ask,stroke,before,after]=cue
      const play=document.createElement('a'),mark=document.createElement('a')
      play.id='play-fraction'
      play.textContent=name
      mark.id='bar-start'
      mark.textContent=(r.traces[stroke-1][0][2]/1000).toFixed(3)+' seconds in'
      question?.replaceChildren('Take a look at ',play,'. '+ask)
      answer?.replaceChildren(before,mark,after)
    }
    const start=r.traces[(cue?.[2]??4)-1][0][2]
    replayLink('#play-fraction','#sample-'+(index+1),()=>choose(index,'link'))
    replayLink('#bar-start','#sample-'+(index+1)+'-at-'+start,()=>moment(index,start))
  }
  function restore(){
    const point=/^#sample-(\d+)-at-(\d+)$/.exec(location.hash)
    if(point&&+point[1]>0&&+point[1]<=records.length){
      moment(Number(point[1])-1,Number(point[2]))
      return
    }
    const target=/^#target-(\d+)$/.exec(location.hash)
    if((target&&Number(target[1])>=1&&Number(target[1])<=records.length)||location.hash==='#writing-example'){
      if(target)choose(Number(target[1])-1,'init')
      stop()
      const pair=$('#writing-example')
      pair.open=true
      position($('#stroke-lesson'))
      return
    }
    const dest=fromHash()
    if(dest>=0)choose(dest,'link')
    else if(location.hash==='#grid'&&standalone)showGrid()
  }
  window.addEventListener('hashchange',event=>{
    if(event.newURL!==location.href)return
    if(internalHash===location.hash){internalHash='';return}
    restore()
  })
  choose(index,'init')
  restore()
})()

;(() => {
  const viewer = document.getElementById("viewer")
  const enlarge = document.getElementById("enlarge")
  if (!viewer?.showModal) {enlarge.hidden=true;return}
  const display = viewer.querySelector("div")
  const caption = viewer.querySelector("form span")
  const gridCaption = caption.textContent
  for (const img of document.querySelectorAll(".training-art img")) {
    const title=img.parentElement.id==="read-and-write" ? "Reading and writing" : "Four attempts"
    const zoom = document.createElement("button")
    zoom.type="button"
    zoom.title="Enlarge diagram"
    zoom.setAttribute("aria-haspopup","dialog")
    zoom.setAttribute("aria-label","Enlarge diagram. "+img.alt)
    img.replaceWith(zoom)
    zoom.append(img)
    zoom.addEventListener("click",()=>{
      caption.textContent=title
      display.replaceChildren(img.cloneNode(true))
      viewer.showModal()
      display.scrollLeft=0
    })
  }
  enlarge.addEventListener("click",()=>{
    caption.textContent=gridCaption
    const art=document.querySelector("#grid .art").cloneNode(true)
    const keys=Array.from(art.querySelectorAll("button"))
    keys.forEach((button,i)=>{
      button.addEventListener("click",()=>{
        viewer.close()
        document.querySelector("#grid button[data-slot='"+i+"']").click()
      })
      button.addEventListener("keydown",e=>{
        const targets={ArrowLeft:i-1,ArrowRight:i+1,ArrowUp:i-4,ArrowDown:i+4,Home:0,End:keys.length-1}
        if(!Object.hasOwn(targets,e.key))return
        e.preventDefault()
        const dest=keys[(targets[e.key]+keys.length)%keys.length]
        button.tabIndex=-1
        dest.tabIndex=0
        dest.focus()
      })
    })
    display.replaceChildren(art)
    viewer.showModal()
    display.scrollLeft=0
  })
  viewer.addEventListener("click",e=>{if(e.target===viewer || e.target.tagName==="IMG") viewer.close()})
  viewer.addEventListener("close",()=>display.replaceChildren())
})()

;(()=>{
  const $=s=>document.querySelector(s)
  const el=(tag,attrs={},str='')=>{
    const n=['circle','polyline'].includes(tag)?document.createElementNS('http://www.w3.org/2000/svg',tag):document.createElement(tag)
    for(const [key,val] of Object.entries(attrs))n.setAttribute(key,String(val))
    if(str)n.textContent=str
    return n
  }
  const num=(value,digits=2)=>Number(value).toFixed(digits).replace(/^-/, '−')
  const eps=$('#rdp-setting')
  if(eps){
    const path=$('.rdp-output'), frames=inklingData['rdp-cache']
    const apply=()=>{
      const item=frames[Math.round(Number(eps.value)*4)]
      const val=String(item.eps)
      const v=item.three.map(([x,y])=>el('circle',{cx:x,cy:y,r:3.8,fill:'#214cc6'}))
      const curve=el('polyline',{points:item.three.map(pt=>pt.join(',')).join(' '),fill:'none',stroke:'#214cc6','stroke-width':'2.25','stroke-linejoin':'round','stroke-linecap':'round'})
      path.replaceChildren(curve,...v)
      $('#rdp-value').textContent=val
      $('#simplified-count').textContent=v.length+' points kept'
      $('#rdp-total').textContent=item.tokens+' tokens for the fraction'
      eps.setAttribute('aria-valuetext',val+' grid units. '+v.length+' points kept in the 3, '+item.total+' in the full expression, '+item.tokens+' tokens.')
    }
    eps.addEventListener('input',apply)
    $('#rdp-default').addEventListener('click',()=>{eps.value='1.5';apply()})
    apply()
    $('.rdp-settings').hidden=false
  }
  const delta=$('#margin-setting')
  if(delta){
    function calc(){
      const g=Number(delta.value),deduct=Math.max(0,.30-g),penalty=deduct*deduct
      const x=55+(g+.25)*375/.90,y=186-penalty*430
      $('.margin-focus').setAttribute('transform','translate('+x+' '+y+')')
      $('#b-likelihood').textContent=num(-2.10-g)
      $('#reward-gap').textContent=num(g)
      $('#loss-penalty').textContent=num(penalty,4)
      $('#loss-sum').textContent=num(2.10+penalty,4)
      const hint=deduct>0?num(deduct)+' short of the margin. The penalty is '+num(deduct)+'².':'Margin reached. Only the supervised loss remains.'
      $('#margin-hint').textContent=hint
      delta.setAttribute('aria-valuetext','Score gap '+num(g)+'. '+hint+' Total loss '+num(2.10+penalty,4))
    }
    $('#margin-default').addEventListener('click',()=>{delta.value='0.10';calc()})
    delta.addEventListener('input',calc)
    calc()
    $('.hinge-settings').hidden=false
  }
  const chart=$('#round-by-round')
  const records=inklingData['checkpoint-samples']
  const cells=Array.from(chart.querySelectorAll('.round-entry'))
  const subset=$('#round-kind'),seek=$('#round-slider')
  let chosen=[],i=0
  const strokes=wire=>wire.split('\n').map(ln=>ln.trim()).filter(l=>/^(?:\d{6})+$/.test(l)).map(l=>l.match(/\d{6}/g).map(pt=>[Number(pt.slice(0,3)),Number(pt.slice(3))]))
  function extent(points){
    if(!points.length)return [0,0,0,0]
    const xx=points.flat().map(p=>p[0]),yy=points.flat().map(p=>p[1])
    const x0=Math.min(...xx),y0=Math.min(...yy)
    const w=Math.max(...xx)-x0,h=Math.max(...yy)-y0
    return [x0+w/2,y0+h/2,w,h]
  }
  function show(ix){
    i=(ix+chosen.length)%chosen.length
    const real=chosen[i],r=records[real]
    const task=r.kind==='write'?'Write':'Complete'
    const prefix=strokes(r.prefix)
    const series=r.ink.map(v=>[...prefix,...strokes(v)])
    const boxes=series.map(extent)
    const scale=Math.min(292/Math.max(1,...boxes.map(b=>b[2])),102/Math.max(1,...boxes.map(b=>b[3])))
    const right=[]
    const list=$('#readback-list')
    list.replaceChildren()
    for(const [k,cell] of cells.entries()){
      const label=cell.querySelector('b').textContent
      const status=cell.querySelector('span'),sheet=cell.querySelector('svg')
      const match=r.correct[k]
      if(match)right.push(label)
      status.textContent=match?'OCR match':'OCR miss'
      status.dataset.pass=match?'yes':'no'
      const audio=label+' drawing, '+status.textContent+'. Transcribed as '+(r.ocr[k]||'empty')+'.'
      sheet.setAttribute('aria-label',audio)
      const [cx,cy]=boxes[k]
      const paths=series[k].map((pts,n)=>{
        const color=n<prefix.length?'#1a202b':'#2249c3'
        const xyz=pts.map(([x,y])=>[(166+(x-cx)*scale).toFixed(3),(64+(y-cy)*scale).toFixed(3)])
        return xyz.length===1?el('circle',{cx:xyz[0][0],cy:xyz[0][1],r:1.55,fill:color}):el('polyline',{stroke:color,'stroke-width':2.55,'stroke-linecap':'round','stroke-linejoin':'round',fill:'none',points:xyz.map(p=>p.join(',')).join(' ')})
      })
      sheet.replaceChildren(...paths)
      const row=el('div')
      row.append(el('span',{},label),el('code',{},r.ocr[k]||'No transcript'))
      list.append(row)
    }
    const votes=$('#panel-votes')
    const past=[0,1,2,0,0], next=[1,2,3,2,3]
    const names=cells.map(c=>c.querySelector('b').textContent)
    const results=r.panel.map((score,k)=>{
      const row=el('div')
      const current=names[next[k]], other=names[past[k]]
      const digits=num(score,3),near=digits==='0.500'
      const win=score>.5?current:other
      row.append(el('span',{},current+' vs. '+other),el('span',{},digits),el('span',{},near?'Near tie':win+' wins'))
      return row
    })
    votes.replaceChildren(...results)
    $('#round-task').textContent=task+' · #'+(real+1)
    $('#round-label').textContent=r.latex
    $('#round-index').textContent=(i+1)+' / '+chosen.length
    seek.value=i+1
    const brief='Formula '+(i+1)+' of '+chosen.length+'. '+task+' '+r.latex+'. '+(right.length?'OCR matched '+right.join(', ')+'.':'No OCR matches.')
    $('#round-announce').textContent=brief
    seek.setAttribute('aria-valuetext',brief)
  }
  function filter(){
    const selected=subset.value
    $('#disagree-hint').hidden=selected!=='disagree'
    chosen=records.flatMap((r,j)=>{
      if(selected==='all'||selected===r.kind)return [j]
      if(selected==='mixed'&&r.correct.some(Boolean)&&!r.correct.every(Boolean))return [j]
      if(selected==='disagree'&&r.correct[0]!==r.correct[2]&&(r.panel[3]>.5)!==r.correct[2])return [j]
      return []
    })
    seek.max=String(chosen.length)
    show(0)
  }
  $('#compare-back').addEventListener('click',()=>show(i-1))
  $('#compare-forward').addEventListener('click',()=>show(i+1))
  seek.addEventListener('input',()=>show(+seek.value-1))
  subset.addEventListener('change',filter)
  filter()
  $('.round-internal').hidden=false
  $('.round-fallback').hidden=true
})()

;(()=>{
  function revealExperiment(){
    const item=document.getElementById(location.hash.slice(1))
    if (!item) return
    const note=item.closest('details.paper-extra')
    if(note)note.open=true
  }
  revealExperiment()
  window.addEventListener('hashchange',revealExperiment)
})()

;(()=>{
  const figure=document.getElementById('preference-ballot')
  if(!figure)return
  const detail=figure.closest('details')
  const controls=figure.querySelector('.vote-controls')
  const filter=controls.querySelector('select')
  const [back,forward]=controls.querySelectorAll('button')
  const rows=Array.from(figure.querySelectorAll('.vote-group'))
  const counter=controls.querySelector('.vote-counter')
  let current=rows.find(r=>!r.hidden)||rows[0]
  let filtered=rows
  function show(index){
    const i=(index+filtered.length)%filtered.length
    current.hidden=true
    current=filtered[i]
    current.hidden=false
    counter.textContent=(i+1)+' / '+filtered.length
    counter.setAttribute('aria-label','Group '+(i+1)+' of '+filtered.length+'. '+current.querySelector('.vote-summary').textContent)
  }
  function refilter(){
    filtered=rows.filter(r=>filter.value==='all'||r.dataset.outcome===filter.value)
    show(Math.max(0,filtered.indexOf(current)))
  }
  filter.addEventListener('change',refilter)
  back.addEventListener('click',()=>show(filtered.indexOf(current)-1))
  forward.addEventListener('click',()=>show(filtered.indexOf(current)+1))
  controls.hidden=false
  refilter()
  function revealRatings(){
    if(detail&&['#human-ratings','#preference-ballot'].includes(location.hash))detail.open=true
  }
  revealRatings()
  window.addEventListener('hashchange',revealRatings)
})()

;(() => {
  const ns='http://www.w3.org/2000/svg'
  const nf=new Intl.NumberFormat('en-US')
  const guide=(parent,tag,attrs)=>{
    const node=document.createElementNS(ns,tag)
    for(const [name,value] of Object.entries(attrs)) node.setAttribute(name,String(value))
    parent.append(node)
    return node
  }
  let showLoss
  for(const node of document.querySelectorAll('.plot')){
    const data=JSON.parse(node.dataset.values)
    const chart=node.querySelector('svg')
    const info=node.querySelector('.plot-values')
    const [x0,x1,y0,y1,lo,hi,min,max]=node.dataset.domain.split(' ').map(Number)
    const key=node.dataset.name
    const legend=key==='loss'?['10 steps','250 steps']:key==='dev'?['Write','Complete','Read']:['Preferred','Rejected']
    const colors=key==='loss'?['#91a4c5','#214cc6']:key==='dev'?['#214cc6','#08765f','#a14820']:['#214cc6','#a14820']
    const g=guide(chart,'g',{'pointer-events':'none','aria-hidden':true})
    const cursor=guide(g,'line',{x1:0,x2:0,y1:y0,y2:y1,stroke:'#65758e','stroke-width':1,'stroke-dasharray':'3 3'})
    const dots=colors.map(color=>guide(g,'circle',{r:5.15,fill:color,stroke:'#fff','stroke-width':1.75}))
    node.setAttribute('role','slider')
    node.tabIndex=0
    node.setAttribute('aria-label',node.dataset.title+'. Use arrow keys to inspect logged values.')
    node.setAttribute('aria-valuemin',data[0][0])
    node.setAttribute('aria-valuemax',data.at(-1)[0])
    node.setAttribute('aria-orientation','horizontal')
    let current=-1
    function select(i,active=true){
      i=Math.max(0,Math.min(i,data.length-1))
      g.setAttribute('visibility',active?'visible':'hidden')
      const [step,...vals]=data[i]
      if(key==='dev')showLoss?.(step,active)
      if(i===current)return
      current=i
      const x=x0+(step-lo)*(x1-x0)/(hi-lo)
      cursor.setAttribute('x1',x)
      cursor.setAttribute('x2',x)
      let readout='Step '+nf.format(step)
      info.firstElementChild.textContent=readout
      dots.forEach((dot,k)=>{
        const v=vals[k]
        dot.setAttribute('opacity',v==null?'0':'1')
        dot.setAttribute('cx',x)
        if(v!=null) dot.setAttribute('cy',y1-(v-min)*(y1-y0)/(max-min))
        const label=legend[k]+' '+(v==null?'—':key==='dev'?v+'%':v.toFixed(3))
        info.children[k+1].textContent=label
        readout+=', '+label
      })
      node.setAttribute('aria-valuenow',step)
      node.setAttribute('aria-valuetext',readout)
    }
    if(key==='loss')showLoss=(s,active)=>select(s/10-1,active)
    const inspect=evt=>{
      const rect=chart.getBoundingClientRect()
      if(!rect.width)return
      const x=(evt.clientX-rect.left)/rect.width*410
      const t=lo+(x-x0)*(hi-lo)/(x1-x0)
      let l=0,r=data.length-1
      while(l<r){const mid=(l+r)>>1;if(data[mid][0]<t)l=mid+1;else r=mid}
      select(l===0||Math.abs(data[l][0]-t)<=Math.abs(data[l-1][0]-t)?l:l-1)
    }
    chart.addEventListener('pointermove',inspect)
    chart.addEventListener('pointerdown',inspect)
    chart.addEventListener('pointerleave',e=>{if(e.pointerType==='mouse' && document.activeElement!==node)select(data.length-1,false)})
    node.addEventListener('focus',()=>select(current))
    node.addEventListener('blur',()=>select(data.length-1,false))
    node.addEventListener('keydown',e=>{
      const delta=key==='loss'?25:1
      const keys={Home:0,End:data.length-1,ArrowLeft:current-1,ArrowRight:current+1,ArrowUp:current+1,ArrowDown:current-1,PageUp:current+delta,PageDown:current-delta}
      if(!Object.hasOwn(keys,e.key))return
      e.preventDefault()
      select(keys[e.key])
    })
    select(data.length-1,false)
  }
})()

;(()=>{
  'use strict'
  const get=id=>document.getElementById(id)
  if(!get('results')&&!get('test-handwriting'))return
  const svgNS='http://www.w3.org/2000/svg'
  const ns=(tag,attrs)=>{
    const node=document.createElementNS(svgNS,tag)
    for(const [key,val] of Object.entries(attrs))node.setAttribute(key,val)
    return node
  }
  const el=(tag,text,cls)=>{
    const node=document.createElement(tag)
    if(text!=null)node.textContent=text
    if(cls)node.className=cls
    return node
  }
  const reduced=()=>window.matchMedia('(prefers-reduced-motion: reduce)').matches
  const blue='#2249c3', carbon='#1a202b'
  const points=s=>s.trim().split(/\s+/).map(p=>p.split(',').map(Number))
  const distance=(a,b)=>Math.hypot(a[0]-b[0],a[1]-b[1])
  // Work in rendered arc length. A short pause separates successive pen lifts.
  const activePlayers=new Set()
  function stopPlayers(){for(const stop of activePlayers)stop()}
  function player(prefix,name,repeat=0){
    const seek=get(prefix+'-seek'),play=get(prefix+'-play'),count=get(prefix+'-count')
    let moves=[],pos=1,frame=0,duration=2000,t0=0,total=1
    function stop(){
      if(frame)cancelAnimationFrame(frame)
      frame=0
      activePlayers.delete(stop)
      const title=pos>=1 ? 'Replay' : 'Play'
      play.textContent=title
      play.setAttribute('aria-label',title+' '+name)
    }
    function draw(v){
      pos=Math.max(0,Math.min(1,v))
      const at=pos*total
      let current=0
      for(const m of moves){
        const t=at-m.start
        if(t<=0){m.node.setAttribute('visibility','hidden');continue}
        m.node.removeAttribute('visibility')
        current++
        if(!m.path)continue
        if(t>=m.len||pos>=1){
          if(m.node.getAttribute('points')!==m.path)m.node.setAttribute('points',m.path)
          continue
        }
        let i=1
        while(i<m.pts.length-1 && m.d[i]<t)i++
        const a=m.pts[i-1],b=m.pts[i],r=(t-m.d[i-1])/Math.max(.00001,m.d[i]-m.d[i-1])
        const next=[a[0]+r*(b[0]-a[0]),a[1]+r*(b[1]-a[1])]
        m.node.setAttribute('points',m.pts.slice(0,i).concat([next]).map(p=>p.join(',')).join(' '))
      }
      seek.value=String(Math.round(pos*1000))
      const label=current+' of '+moves.length+' strokes'
      if(repeat||seek.getAttribute('aria-valuetext')!==label){
        if(repeat){
          const active=Math.floor(Math.max(0,current-1)/repeat)
          for(let i=0;i<moves.length;i++){
            const old=pos>0&&pos<1&&i<active*repeat
            const node=moves[i].node,attr=moves[i].path?'stroke':'fill'
            if(old){
              node.setAttribute(attr,'#c8d2e3')
              node.setAttribute('opacity','.62')
            }else{
              node.setAttribute(attr,blue)
              node.removeAttribute('opacity')
            }
          }
        }
        count.textContent=current+' / '+moves.length
        count.title=label
        seek.setAttribute('aria-valuetext',label)
      }
    }
    function tick(now){
      draw((now-t0)/duration)
      if(pos>=1)stop()
      else frame=requestAnimationFrame(tick)
    }
    function start(together=false){
      if(!together)stopPlayers()
      stop()
      activePlayers.add(stop)
      if(pos>=1)draw(0)
      t0=performance.now()-pos*duration
      play.textContent='Pause'
      play.setAttribute('aria-label','Pause '+name)
      frame=requestAnimationFrame(tick)
    }
    function set(nodes,auto=false,cycle=0){
      repeat=cycle
      stop()
      total=0
      moves=nodes.map(node=>{
        const path=node.getAttribute('points'),pts=path?points(path):[],d=[0]
        for(let i=1;i<pts.length;i++)d.push(d[i-1]+distance(pts[i],pts[i-1]))
        const len=d[d.length-1],start=total
        total+=Math.max(len,6)+18
        return {node,start,path,pts,d,len}
      })
      duration=Math.min(8000,Math.max(1850,total*2.35))
      get(prefix+'-controls').hidden=!moves.length
      draw(1)
      stop()
      if(auto&&moves.length&&!reduced())start()
    }
    seek.addEventListener('input',()=>{stopPlayers();draw(+seek.value/1000);stop()})
    play.addEventListener('click',()=>frame?stop():start())
    return {set,stop,restart(){if(moves.length){draw(1);start(true)}}}
  }
  const rows=inklingData.heldout
  // Same corner-preserving Catmull–Rom interpolation as handwriting.ink.smooth.
  function smooth(p){
    if(p.length<3)return p
    const angle=[0],corners=new Set([0,p.length-1])
    for(let i=1;i<p.length;i++){
      angle.push(Math.atan2(p[i][1]-p[i-1][1],p[i][0]-p[i-1][0])*180/Math.PI)
      if(i>1&&Math.abs((angle[i]-angle[i-1]+540)%360-180)>70)corners.add(i-1)
    }
    const result=[]
    for(let i=0;i<p.length-1;i++){
      const b=p[i],c=p[i+1],a=corners.has(i)?b:p[i-1],d=corners.has(i+1)?c:p[i+2]
      const reach=distance(b,c)
      const slope=(x,y)=>{
        const cap=Math.min(.5,reach/Math.max(.000002,distance(x,y)))
        return [(y[0]-x[0])*cap,(y[1]-x[1])*cap]
      }
      const u=slope(a,c),v=slope(b,d)
      for(let j=0;j<8;j++){
        const t=j/8,tt=t*t,ttt=t*tt
        result.push([0,1].map(k=>(2*ttt-3*tt+1)*b[k]+(ttt-2*tt+t)*u[k]+(3*tt-2*ttt)*c[k]+(ttt-tt)*v[k]))
      }
    }
    result.push(p[p.length-1])
    return result
  }
  const strokes=wire=>wire.trim().split('\n').filter(Boolean).map(l=>smooth(l.match(/[0-9]{6}/g).map(t=>[Number(t.slice(0,3)),Number(t.slice(3))])))
  const fixed=v=>String(Math.round(v*1000)/1000)
  const initial=(row,n)=>row.h.split('\n').slice(0,n).join('\n')
  const small={w:270,h:142,x:226,y:90,t:2.6}, large={w:620,h:248,x:562,y:193,t:3.7}
  // Use one scale for all the strokes under comparison.
  function projection(paths,width,height){
    let minX=Infinity,minY=Infinity,maxX=-Infinity,maxY=-Infinity
    for(const part of paths)for(const [a,b] of part){
      minX=Math.min(a,minX);maxX=Math.max(a,maxX)
      minY=Math.min(b,minY);maxY=Math.max(b,maxY)
    }
    const midX=(maxX+minX)/2,midY=(maxY+minY)/2
    const scale=Math.min(width/Math.max(1,maxX-minX),height/Math.max(1,maxY-minY))
    return (part,x,y,t,color)=>{
      const coords=part.map(([a,b])=>[fixed((a-midX)*scale+x),fixed((b-midY)*scale+y)])
      const dot=coords.every(pt=>pt[0]===coords[0][0]&&pt[1]===coords[0][1])
      return dot?ns('circle',{cx:coords[0][0],cy:coords[0][1],r:(t*.62).toFixed(2),fill:color}):
        ns('polyline',{points:coords.map(pt=>pt.join(',')).join(' '),stroke:color,'stroke-width':t,fill:'none','stroke-linejoin':'round','stroke-linecap':'round'})
    }
  }

  function browse(prefix,records,first,render){
    const figure=get('test-'+prefix)
    const nav=get(prefix+'-nav'),select=get(prefix+'-select'),target=get(prefix+'-target')
    const attempts=[...nav.querySelectorAll('.completion-attempts button')]
    const math=get(prefix+'-labels').content.children
    let index=-1,attempt=0
    const options=document.createDocumentFragment()
    records.forEach((row,i)=>{
      const option=el('option',(i+1)+'.  '+row.l)
      option.value=String(i+1)
      options.appendChild(option)
    })
    select.replaceChildren(options)
    function display(i,a,animate=false){
      const row=records[i]
      if(i!==index){
        target.replaceChildren(math[i].cloneNode(true))
        target.title=row.l
        select.value=String(i+1)
        get(prefix+'-number').textContent=(i+1)+' / '+records.length
      }
      attempts.forEach((button,n)=>button.setAttribute('aria-pressed',String(n===a)))
      const brief='Formula '+(i+1)+' of '+records.length+'. '+row.l+'.'+(attempts.length?' Attempt '+(a+1)+' of '+attempts.length+'.':'')
      get(prefix+'-announcement').textContent=brief
      figure.setAttribute('aria-label',(attempts.length?'Handwriting completion. ':'Baseline comparison. ')+brief)
      const changed=i!==index
      index=i
      attempt=a
      render(row,i,a,animate,changed,brief)
    }
    function choose(i,a){
      display((i+records.length)%records.length,a,true)
      const hash='#'+figure.id+(index===first&&!attempt?'':'-'+(index+1)+(attempts.length?'-'+(attempt+1):''))
      try{history.replaceState(history.state,'',hash)}catch{}
    }
    get(prefix+'-prev').addEventListener('click',()=>choose(index-1,attempt))
    get(prefix+'-next').addEventListener('click',()=>choose(index+1,attempt))
    select.addEventListener('change',()=>choose(select.selectedIndex,attempt))
    attempts.forEach((button,a)=>button.addEventListener('click',()=>choose(index,a)))
    nav.addEventListener('keydown',e=>{
      if(e.target.tagName!=='BUTTON'||e.metaKey||e.altKey||e.ctrlKey)return
      const step=e.key==='ArrowRight'?1:e.key==='ArrowLeft'?-1:0
      if(!step)return
      e.preventDefault()
      if(attempts.includes(e.target)){
        choose(index,(attempt+step+attempts.length)%attempts.length)
        attempts[attempt].focus({preventScroll:true})
      }else choose(index+step,attempt)
    })
    function fromLink(){
      const match=new RegExp('^#'+figure.id+'-([0-9]+)'+(attempts.length?'-([123])':'')+'$').exec(location.hash)
      if(match&&records[Number(match[1])-1]){
        display(Number(match[1])-1,Number(match[2]||1)-1)
        figure.scrollIntoView?.({block:'start'})
      }else if(index<0||location.hash==='#'+figure.id)display(first,0)
    }
    nav.hidden=false
    fromLink()
    window.addEventListener('hashchange',fromLink)
    return ()=>{choose(first,0);get(prefix+'-next').focus({preventScroll:true})}
  }
  function completionFigure(figure,records){
    const first=records.findIndex(row=>row.id==='c2523167f08d3718')
    const picture=figure.querySelector('.test-two svg')
    const [left,right]=picture.querySelectorAll('g')
    const [, ,before,after]=picture.querySelectorAll('text')
    const caption=figure.querySelector('figcaption')
    const original=caption?.cloneNode(true)
    const lead=player('fraction-test','completion')
    let project,additions,input
    const amount=n=>n===1?'stroke':'strokes'
    const reset=browse('completion',records,first,(row,i,a,animate,changed,brief)=>{
      if(changed){
        input=strokes(initial(row,row.p))
        additions=row.r.map(r=>strokes(r[4]))
        project=projection([...input,...additions.flat()],248,183)
        left.replaceChildren(...input.map(p=>project(p,170,133,3.85,carbon)))
        before.textContent=row.p+' '+amount(row.p)
      }
      const moving=additions[a].map(p=>project(p,510,133,3.85,blue))
      right.replaceChildren(...input.map(p=>project(p,510,133,3.85,carbon)),...moving)
      after.textContent=moving.length+' new '+amount(moving.length)
      const result=row.r[a]
      const description=brief+' The writer supplied '+before.textContent+'. Inkling added '+moving.length+' '+amount(moving.length)+'.'
      picture.setAttribute('aria-label',description)
      picture.querySelector('title').textContent=description
      if(caption){
        if(i===first&&a===0)caption.replaceChildren(...original.cloneNode(true).childNodes)
        else{
          const note=el('span',null,'completion-note')
          if(result[1])note.textContent='TexTeller matched the target formula.'
          else if(result[0])note.append('TexTeller read ',el('code',result[0]),'.')
          else note.textContent='TexTeller returned no transcription.'
          const back=el('button','Back to (3ⁿ + 1)/2')
          back.type='button'
          back.addEventListener('click',()=>reset())
          caption.replaceChildren(note,' Timing is illustrative. ',back)
        }
      }
      lead.set(moving,animate)
    })
  }
  if(get('test-completion'))completionFigure(get('test-completion'),rows.continue)

  function comparisonFigure(figure,records){
    const source=inklingData['test-prompts'],data=JSON.parse(source)
    const choice=get('test-prompt-choice'),buttons=get('test-replies')
    const models=[...choice.options].map(opt=>opt.value)
    const players=models.map((_,k)=>player('compare-'+(k+1),choice.options[k].textContent+' drawing'))
    const scenes=[...figure.querySelectorAll('.baseline-drawing')]
    const first=records.findIndex(row=>row.id==='4575ea67a0a83330')
    const caption=figure.querySelector('figcaption'),original=caption?.cloneNode(true)
    const byId=new Map(data.samples.map(r=>[r.id,r]))
    let sample
    function inspect(){
      const key=choice.value
      get('test-prompt').textContent=data.prompt_prefix[key]+sample.latex
      get('test-reply').textContent=sample[key]
      get('test-prompt').scrollTop=get('test-reply').scrollTop=0
    }
    choice.addEventListener('change',inspect)
    get('comparison-export').href='data:application/json;base64,'+btoa(source)
    get('baseline-replay').addEventListener('click',()=>{
      stopPlayers()
      for(const p of players)p.restart()
    })
    const reset=browse('baseline',records,first,(row,i)=>{
      sample=byId.get(row.id)
      const full='\n'+sample.original_examples+'\n'
      const copies=data.demonstrations.filter(d=>full.includes('\n'+d.ink+'\n'))
      for(const [m,key] of models.entries()){
        const lines=sample[key].split(/\r?\n/).map(l=>l.trim()).filter(l=>/^(?:[0-9]{6})+$/.test(l))
        const paths=strokes(lines.join('\n'))
        let repeat=0
        if(m===0)for(const d of copies){
          const demo=d.ink.split('\n')
          if(lines.length>demo.length&&lines.every((v,j)=>j===lines.length-1?demo[j%demo.length].startsWith(v):v===demo[j%demo.length]))repeat=demo.length
        }
        if(!paths.length){
          scenes[m].replaceChildren(el('span','No valid strokes'))
          players[m].set([])
          continue
        }
        const project=projection(paths,270,98)
        const pic=ns('svg',{viewBox:'0 0 316 132',width:316,height:132,role:'img','aria-label':choice.options[m].textContent+' for '+row.l+', '+paths.length+' strokes'})
        const g=ns('g',{}),ink=paths.map(p=>project(p,158,66,2.9,blue))
        g.append(...ink)
        pic.appendChild(g)
        scenes[m].replaceChildren(pic)
        players[m].set(ink,false,repeat)
      }
      inspect()
      if(!caption)return
      if(i===first)caption.replaceChildren(...original.cloneNode(true).childNodes)
      else{
        const sentence=el('span')
        if(copies.length){
          sentence.append('The original model copied ')
          copies.forEach((d,j)=>{
            if(j)sentence.append(j===copies.length-1?' and ':', ')
            sentence.append(el('code',d.latex))
          })
          sentence.append(' from the prompt.')
        }else if(get('compare-1-controls').hidden)sentence.textContent='The original reply contained no complete lines of coordinates.'
        else sentence.textContent='The original model returned coordinates without copying a full example.'
        const back=el('button','Back to y = x² − x − 2')
        back.type='button'
        back.addEventListener('click',()=>reset())
        caption.replaceChildren(sentence,' ',back)
      }
    })
    buttons.hidden=false
    figure.querySelector('.test-examples').hidden=false
    get('baseline-static').hidden=true
  }
  if(get('test-baseline'))comparisonFigure(get('test-baseline'),rows.write)

  // For continuation, lock the human prefix to one coordinate frame across all checkpoints.
  function drawSample(row,task,which,seed,big){
    const human=which==='h'||task==='read'
    const shown=human?row.h:(row.p?initial(row,row.p)+'\n':'')+row[which][seed][4]
    const paths=strokes(shown)
    const {w,h,x,y,t}=big?large:small
    const bounds=big&&row.p ? strokes([row.h,row.s[seed][4],row.r[seed][4]].join('\n')):paths
    const project=projection(bounds,x,y)
    const pic=ns('svg',{viewBox:'0 0 '+w+' '+h,width:w,height:h,role:'img','aria-label':(human?'Human handwriting for ':row.p?'Human start and Inkling’s completion for ':'Inkling’s drawing for ')+row.l})
    const moving=[]
    for(const [i,part] of paths.entries()){
      const shape=project(part,w/2,h/2+(big?0:4),t,human||i<row.p?carbon:blue)
      pic.appendChild(shape)
      if(i>=row.p)moving.push(shape)
    }
    return {pic,moving}
  }
  const viewer=get('test-viewer')
  if(!viewer || !get('test-browse') || typeof viewer.showModal!=='function')return
  const filter=get('test-filter'),seedChoice=get('test-seed')
  const tabs=[...document.querySelectorAll('#test-browse [data-task]')]
  const models=[...document.querySelectorAll('#test-model [data-test-model]')]
  const label={write:'Writing',continue:'Completion',read:'Reading'},pageSize=12
  const detail=player('test-detail','pen strokes')
  let task='write',which='r',selected=0,first=0,seed=0,lastTile=null,indices=[]
  const note=get('test-note'),drawingNote=note.textContent
  const legend=get('test-legend'),reset=get('test-reset')
  function passes(r){
    const result=r.r[seed],sft=r.s[seed][1],hit=result[1]
    switch(filter.value){
      case 'hit':return hit===1
      case 'miss':return hit===0
      case 'gain':return !sft&&hit
      case 'loss':return sft&&!hit
      case 'split':return task!=='read'&&hit!==result[3]
      default:return true
    }
  }
  function rebuild(){
    first=0
    if(task==='read'&&filter.value==='split')filter.value='all'
    filter.querySelector('option[value="split"]').disabled=task==='read'
    seedChoice.parentElement.hidden=task==='read'
    seed=task==='read'?0:Number(seedChoice.value)
    for(const tab of tabs)tab.setAttribute('aria-pressed',String(tab.dataset.task===task))
    indices=rows[task].map((r,i)=>i).filter(i=>passes(rows[task][i]))
    showPage()
  }
  function showPage(){
    const list=get('test-grid')
    const end=Math.min(first+pageSize,indices.length)
    list.replaceChildren()
    get('test-page').textContent=indices.length?(first+1)+'–'+end+' of '+indices.length:'0 of 0'
    get('test-page-prev').disabled=first===0
    get('test-page-next').disabled=end===indices.length
    note.textContent=task==='read'?'Select a sample to compare transcriptions.':drawingNote
    legend.textContent=task==='read'?'Black · Human input':task==='continue'?'Black · Human start     Blue · Inkling':''
    reset.hidden=task==='write'&&!seed&&!first&&filter.value==='all'
    reset.parentElement.hidden=reset.hidden
    get('test-handwriting').setAttribute('aria-label',label[task]+' test samples. '+(task==='read'?'Greedy decoding.':'Seed '+(42+seed)+'.')+' '+get('test-page').textContent+'.')
    list.classList.toggle('test-full',end-first===pageSize)
    for(let v=first;v<end;v++){
      const index=indices[v],r=rows[task][index]
      const tile=el('button'),n=index+1
      tile.type='button'
      tile.dataset.n=String(n)
      tile.setAttribute('aria-haspopup','dialog')
      tile.setAttribute('aria-label',label[task]+' sample '+n+'. '+r.l+'. '+(r.r[seed][1]?'Match':'Miss')+'. Replay and compare.')
      const {pic}=drawSample(r,task,'r',seed,false)
      pic.setAttribute('aria-hidden','true')
      tile.append(el('span',n),pic)
      tile.addEventListener('click',()=>openAt(v,tile))
      list.appendChild(tile)
    }
    if(!indices.length)list.append(el('span','No samples match these settings.'))
  }
  function readingLine(title,latex,hit){
    const line=el('div')
    const code=el('code',latex||'No transcription')
    line.append(el('span',title),code)
    if(hit!=null)line.append(el('span',hit?'Match':'Miss',hit?'test-hit':'test-miss'))
    return line
  }
  function showDetail(auto){
    const index=indices[selected],r=rows[task][index],read=task==='read',human=which==='h'
    const mode=human?r.u:r[which][seed]
    const heading=label[task]+' · '+(index+1)
    get('test-focus-title').textContent=heading
    get('test-view-prev').disabled=selected===0
    get('test-view-next').disabled=selected===indices.length-1
    get('test-id').textContent=r.id
    const link=get('test-related')
    const target=task==='continue'?'test-completion':'test-baseline'
    link.hidden=read||!get(target)
    if(!link.hidden){
      link.href='#'+target+'-'+(index+1)+(task==='continue'?'-'+(seed+1):'')
      link.textContent=task==='continue'?'See all three continuations →':'Compare all three models at seed 42 →'
    }else link.removeAttribute('href')
    get('test-seed-label').textContent=read?'Greedy':human?'MathWriting':'Seed '+(seed+42)
    for(const button of models){
      button.hidden=read&&button.dataset.testModel==='h'
      button.setAttribute('aria-pressed',String(button.dataset.testModel===which))
    }
    const {pic,moving}=drawSample(r,task,which,seed,true)
    get('test-ink').replaceChildren(pic)
    detail.set(moving,auto)
    const score=get('test-truth')
    score.replaceChildren(readingLine(read?'Label':'Target',r.l))
    if(read)score.append(readingLine('Inkling',mode[0],mode[1]))
    else score.append(readingLine('TexTeller',mode[0],mode[1]),readingLine('Qwen',mode[2],mode[3]))
    get('test-context').textContent=read?'Human coordinates → LaTeX':human?
      (r.p?'Human continuation in black':'Human reference'):(r.p?r.p+' human strokes + '+moving.length+' new':'Inkling · '+moving.length+' strokes')
    viewer.scrollTop=0
  }
  function openAt(v,tile){
    stopPlayers()
    selected=v
    lastTile=tile
    which='r'
    showDetail(true)
    viewer.showModal()
  }
  function stepBy(step){
    const next=selected+step
    if(next<0||next>=indices.length)return
    selected=next
    if(selected<first||selected>=first+pageSize){
      first=Math.floor(selected/pageSize)*pageSize
      showPage()
    }
    lastTile=get('test-grid').querySelector('[data-n="'+(indices[selected]+1)+'"]')
    showDetail(true)
  }
  tabs.forEach(tab=>tab.addEventListener('click',()=>{task=tab.dataset.task;rebuild()}))
  filter.addEventListener('change',rebuild)
  seedChoice.addEventListener('change',rebuild)
  get('test-page-prev').addEventListener('click',()=>{first=Math.max(0,first-pageSize);showPage()})
  get('test-page-next').addEventListener('click',()=>{first+=pageSize;showPage()})
  get('test-view-prev').addEventListener('click',()=>stepBy(-1))
  get('test-view-next').addEventListener('click',()=>stepBy(1))
  reset.addEventListener('click',()=>{seedChoice.value='0';filter.value='all';task='write';rebuild();tabs[0].focus()})
  get('test-close').addEventListener('click',()=>viewer.close())
  get('test-related').addEventListener('click',event=>{
    if(event.ctrlKey||event.metaKey||event.shiftKey||event.altKey)return
    const section=task==='continue'?'completion':'baseline'
    lastTile=null
    viewer.close()
    if(location.hash===event.currentTarget.hash)get('test-'+section).scrollIntoView?.({block:'start'})
    get(section+'-next').focus({preventScroll:true})
  })
  models.forEach(button=>button.addEventListener('click',()=>{which=button.dataset.testModel;showDetail(false)}))
  viewer.addEventListener('keydown',e=>{
    if(e.target.tagName==='INPUT'||e.metaKey||e.ctrlKey||e.altKey)return
    if(e.key==='ArrowLeft'||e.key==='ArrowRight'){
      e.preventDefault()
      stepBy(e.key==='ArrowLeft'?-1:1)
    }
  })
  viewer.addEventListener('click',e=>{
    if(e.target!==viewer)return
    const r=viewer.getBoundingClientRect()
    if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)viewer.close()
  })
  viewer.addEventListener('close',()=>{
    detail.stop()
    if(lastTile?.isConnected)lastTile.focus({preventScroll:true})
  })
  rebuild()
  get('test-browse').hidden=false
  get('test-static').hidden=true
})()

;(()=>{
  const figure=document.getElementById('sft-writing-completion')
  if(!figure)return
  const strokes=[...figure.querySelectorAll('path[data-from]')].map(node=>({
    node,from:Number(node.dataset.from),to:Number(node.dataset.to)
  }))
  const controls=document.getElementById('sft-duo-controls')
  const play=document.getElementById('sft-duo-play')
  const seek=document.getElementById('sft-duo-seek')
  const duration=Number(figure.dataset.duration)
  const motion=window.matchMedia('(prefers-reduced-motion: reduce)')
  let frame=0,position=duration,origin=0,engaged=false,visible=false
  function show(t){
    position=Math.min(duration,Math.max(0,t))
    for (const {node,from,to} of strokes){
      const u=Math.max(0,Math.min(1,(position-from)/(to-from)))
      if (!u) {node.setAttribute('visibility','hidden');continue}
      node.removeAttribute('visibility')
      if(u===1)node.removeAttribute('stroke-dasharray')
      else node.setAttribute('stroke-dasharray',(1000*(u+.032*Math.sin((u-.5)*Math.PI*2))).toFixed(2)+' 1100')
    }
    const v=Math.round(position*1000/duration)
    seek.value=String(v)
    seek.setAttribute('aria-valuetext',Math.round(v/10)+'% of writing and completion')
  }
  function describe(){
    const name=frame?'Pause':position>=duration?'Replay':'Play'
    play.textContent=name
    play.setAttribute('aria-label',name+' writing and completion')
  }
  function stop(){
    if(frame)cancelAnimationFrame(frame)
    frame=0
    describe()
  }
  function step(ts){
    if(!frame)return
    let t=ts-origin
    if(t>=duration){
      if(engaged){show(duration);stop();return}
      if(t>=duration+2240){origin=ts;t=0}
    }
    show(t)
    frame=requestAnimationFrame(step)
  }
  function run(){
    if(frame)return
    if(position>=duration)show(0)
    origin=performance.now()-position
    frame=requestAnimationFrame(step)
    describe()
  }
  function auto(){
    if(!visible||document.hidden){stop();return}
    if(!engaged&&!motion.matches)run()
  }
  play.addEventListener('click',()=>{engaged=true;frame?stop():run()})
  seek.addEventListener('input',()=>{
    engaged=true
    show(+seek.value*duration/1000)
    stop()
  })
  show(duration)
  controls.hidden=false
  if(typeof IntersectionObserver==='function'){
    const watch=new IntersectionObserver(rows=>{
      const ratio=rows[rows.length-1].intersectionRatio
      if(ratio>=.52)visible=true
      if(ratio<.05)visible=false
      auto()
    },{threshold:[0,.05,.52]})
    watch.observe(figure.querySelector('.duo-stages'))
    document.addEventListener('visibilitychange',auto)
    motion.addEventListener?.('change',()=>{if(motion.matches){show(duration);stop()}else auto()})
  }
})()

;(()=>{
  const find=id=>document.getElementById(id)
  if(!find('sft-lab'))return
  const examples=inklingData['sft-tokens']
  const options=Array.from(document.querySelectorAll('#sft-lab [data-direction]'))
  const slider=find('sft-token'),back=find('sft-back'),forward=find('sft-forward')
  const point=(node,txt)=>{
    const chip=document.createElement('code')
    chip.textContent=txt==='\n'?'↵':txt
    if(txt==='\n')chip.setAttribute('aria-label','line break')
    node.append(chip)
  }
  let task=0,locations=[2,1]
  function paint(){
    const row=examples[task]
    const n=+slider.value
    locations[task]=n
    const earlier=row.tokens.slice(0,n-1),next=row.tokens[n-1]
    const prefix=find('sft-prefix'),target=find('sft-next')
    prefix.replaceChildren()
    if(!earlier.length){
      const empty=document.createElement('span')
      empty.textContent='Start of reply'
      prefix.append(empty)
    }
    if(earlier.length>4){
      const dots=document.createElement('span')
      dots.textContent='…'
      prefix.append(dots)
    }
    for(const part of earlier.slice(-4))point(prefix,part)
    target.replaceChildren()
    point(target,next)
    const index='Token '+n+' of '+row.tokens.length
    let note='Reading · LaTeX'
    if(!task){
      const stroke=earlier.filter(s=>s==='\n').length+1
      const k=earlier.length-earlier.lastIndexOf('\n')-1
      const action=next==='\n'?'lift the pen':'point '+(Math.floor(k/2)+1)+' · '+(k%2?'y':'x')
      note='Stroke '+stroke+' · '+action
    }
    find('sft-index').textContent=index
    find('sft-action').textContent=note
    slider.setAttribute('aria-valuetext',index+'. '+note+'. Target '+(next==='\n'?'line break':next))
    back.disabled=n<=1
    forward.disabled=n>=row.tokens.length
  }
  function choose(t){
    task=t
    for(const [i,choice] of options.entries())choice.setAttribute('aria-pressed',String(i===t))
    slider.max=String(examples[t].tokens.length)
    slider.value=String(locations[t])
    paint()
  }
  options.forEach((b,i)=>b.addEventListener('click',()=>choose(i)))
  back.addEventListener('click',()=>{slider.value=String(+slider.value-1);paint()})
  forward.addEventListener('click',()=>{slider.value=String(+slider.value+1);paint()})
  slider.addEventListener('input',paint)
  choose(0)
  find('sft-summary').hidden=true
  find('sft-lab').hidden=false
})()

// Loop silently in view. A request for audio restarts at the beginning of the sentence.
;(() => {
  const clips = Array.from(document.querySelectorAll('.lecture-clip video'))
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)')
  const auto = () => !reduced.matches && !navigator.connection?.saveData

  for (const video of clips) {
    const figure = video.closest('figure')
    const button = figure.querySelector('button')
    let visible = false
    let userPaused = false

    function updateSound() {
      if (!video.muted) {
        for (const other of clips) if (other !== video) other.muted = true
      }
      video.loop = video.muted && auto()
      button.textContent = video.muted || video.paused ? 'Play with sound' : 'Mute'
    }

    function start() {
      // Browsers may disallow autoplay. The standard player is still usable.
      video.play().catch(() => {
        if (video.paused) {
          video.muted = true
          updateSound()
        }
      })
    }

    function syncPlayback() {
      if (!visible || document.hidden) {
        video.pause()
        video.muted = true
      } else if (auto() && !userPaused && video.paused) {
        start()
      }
      updateSound()
    }

    button.hidden = false
    button.addEventListener('click', () => {
      if (video.muted || video.paused) {
        video.currentTime = 0
        video.muted = false
        updateSound()
        start()
      } else {
        video.muted = true
      }
    })
    video.addEventListener('volumechange', updateSound)
    video.addEventListener('play', () => {
      userPaused = false
      updateSound()
    })
    video.addEventListener('pause', () => {
      if (visible && !document.hidden && !video.ended) userPaused = true
      updateSound()
    })
    video.addEventListener('ended', () => {
      video.muted = true
      syncPlayback()
    })
    video.addEventListener('error', () => {
      const fallback = document.createElement('img')
      fallback.alt = video.getAttribute('aria-label')
      fallback.src = auto() ? figure.querySelector('a[download]').href : video.poster
      video.replaceWith(fallback)
      button.hidden = true
    }, { once: true })

    if ('IntersectionObserver' in window) {
      const observer = new IntersectionObserver(entries => {
        visible = entries[entries.length - 1].intersectionRatio >= 0.3
        syncPlayback()
      }, {threshold: 0.3})
      observer.observe(video)
      document.addEventListener('visibilitychange', syncPlayback)
    }
    reduced.addEventListener?.('change', () => {
      if (reduced.matches && video.muted) video.pause()
      updateSound()
    })
    updateSound()
  }
})()
