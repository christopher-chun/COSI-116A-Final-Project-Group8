/* global d3, BTT */
function sizeChart() {
  let dispatcher, rows, root;
  const width=660,height=320,m={left:200,right:80,top:16,bottom:45};
  const x=d3.scaleLinear().domain([0,100]).range([m.left,width-m.right]);
  const y=d3.scaleBand().domain(BTT.sizes).range([m.top,height-m.bottom]).padding(.25);
  function chart(selector,data) {
    rows=data;
    root=d3.select(selector).append('svg').attr('viewBox',`0 0 ${width} ${height}`).attr('class','chart-svg').attr('aria-label','Share of systems with a health-based violation by population size, 2021 through 2025');
    root.append('g').attr('transform',`translate(0,${height-m.bottom})`).call(d3.axisBottom(x).ticks(5).tickFormat(d=>d+'%'));
    root.append('g').attr('transform',`translate(${m.left},0)`).call(d3.axisLeft(y).tickSize(0));
    root.append('text').attr('x',m.left).attr('y',height-5).attr('class','axis-title').text('Systems with a health-based violation (%)');
    chart.update({states:[],sizes:[]});
    dispatcher.on('selectionUpdated.size',f=>chart.update(f));
    return chart;
  }
  chart.update=f=>{
    const values=BTT.sizeSummary(rows,f);
    const bars=root.selectAll('.size-mark').data(values,d=>d.size).join('g').attr('class','size-mark')
      .attr('role','button').attr('tabindex',0).attr('aria-pressed',d=>f.sizes.includes(d.size))
      .attr('aria-label',d=>`${d.size}: ${d.percent===null?'no systems':d.percent.toFixed(1)+' percent'}, ${d.systems} systems. Activate to filter quarterly counts.`)
      .style('opacity',d=>f.sizes.length&&!f.sizes.includes(d.size)?.35:1);
    bars.selectAll('rect').data(d=>[d]).join('rect').attr('x',m.left).attr('y',d=>y(d.size))
      .attr('width',d=>d.percent===null?0:x(d.percent)-m.left).attr('height',y.bandwidth()).attr('fill',d=>BTT.blue(d.percent))
      .attr('stroke',d=>f.sizes.includes(d.size)?'#111':'none').attr('stroke-width',2);
    bars.selectAll('text').data(d=>[d]).join('text').attr('x',d=>x(d.percent||0)+6).attr('y',d=>y(d.size)+y.bandwidth()/2).attr('dy','.35em')
      .text(d=>d.percent===null?'No systems':d.percent.toFixed(1)+'%');
    function choose(event,d){const sizes=event.shiftKey?new Set(f.sizes):new Set(); if(f.sizes.includes(d.size)) sizes.delete(d.size);else sizes.add(d.size); dispatcher.call('filterChanged',chart,{sizes:[...sizes],pwsid:null});}
    bars.on('click',choose).on('keydown',(e,d)=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();choose(e,d);}})
      .on('mouseenter focus',(e,d)=>BTT.tip(e,`${d.size}: ${d.health.toLocaleString()} of ${d.systems.toLocaleString()} systems had a health-based violation beginning in 2021–2025. Click to filter; Shift-click to select multiple sizes.`))
      .on('mouseleave blur',BTT.hideTip);
  };
  chart.selectionDispatcher=function(v){if(!arguments.length)return dispatcher;dispatcher=v;return chart;};
  return chart;
}
