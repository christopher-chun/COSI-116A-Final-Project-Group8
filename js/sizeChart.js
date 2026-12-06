/* global d3, BTT */
function sizeChart() {
  let dispatcher, rows, root, filters = {states:[],sizes:[]};
  const width=660,height=320,m={left:200,right:80,top:16,bottom:45};
  const x=d3.scaleLinear().domain([0,100]).range([m.left,width-m.right]);
  const y=d3.scaleBand().domain(BTT.sizes).range([m.top,height-m.bottom]).padding(.25);
  function chart(selector,data) {
    rows=data;
    root=d3.select(selector).append('svg').attr('viewBox',`0 0 ${width} ${height}`).attr('class','chart-svg').attr('aria-label','Share of systems with a health-based violation by population size, 2021 through 2025');
    const xAxis = root.append("g").attr("transform", `translate(0,${height-m.bottom})`);
    const yAxis = root.append('g');
    const axisTitle = root.append('text').attr('y',height-5).attr('class','axis-title');
    BTT.watchWidth(d3.select(selector).node(), available => {
      const w = Math.min(width, available);
      const compact = w < 500;
      m.left = compact ? 89 : 190;
      x.range([m.left, w - (compact ? 55 : 72)]);
      root.attr('viewBox', `0 0 ${w} ${height}`);
      xAxis.call(d3.axisBottom(x).ticks(compact ? 3 : 5).tickFormat(d => d + '%'));
      const bands = ['≤500', '501–3,300', '3,301–10,000', '10,001–100,000', '>100,000', 'Unknown'];
      yAxis.attr('transform', `translate(${m.left},0)`).call(d3.axisLeft(y).tickSize(0)
        .tickFormat((d,i) => compact ? bands[i] : d));
      axisTitle.attr('x', w / 2).attr('text-anchor','middle').text('Systems with a health-based violation (%)');
      chart.update(filters);
    });
    dispatcher.on('selectionUpdated.size',f=>chart.update(f));
    return chart;
  }
  chart.update=f=>{
    filters = f;
    const values=BTT.sizeSummary(rows,f);
    const bars=root.selectAll('.size-mark').data(values,d=>d.size).join('g').attr('class','size-mark')
      .attr('role','button').attr('tabindex',0).attr('aria-pressed',d=>f.sizes.includes(d.size))
      .attr('aria-label',d=>`${d.size}: ${d.percent===null?'no systems':d.percent.toFixed(1)+' percent'}, ${d.systems} systems. Activate to filter quarterly counts.`)
      .style('opacity',d=>f.sizes.length&&!f.sizes.includes(d.size)?.35:1);
    bars.selectAll('.row-hit').data(d=>[d]).join('rect').attr('class','row-hit')
      .attr('x',0).attr('width',x.range()[1]+45).attr('y',d=>y(d.size)-4).attr('height',y.step()).attr('fill','transparent');
    bars.selectAll('.size-bar').data(d=>[d]).join('rect').attr('class','size-bar').attr('x',m.left).attr('y',d=>y(d.size))
      .attr('width',d=>d.percent===null?0:x(d.percent)-m.left).attr('height',y.bandwidth()).attr('fill',d=>BTT.blue(d.percent))
      .attr('stroke',d=>f.sizes.includes(d.size)?'var(--map-dark)':'none').attr('stroke-width',2);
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
