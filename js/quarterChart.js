/* global d3, BTT */
function quarterChart() {
  let dispatcher,rows,root;
  const width=1080,height=385,m={left:65,right:20,top:45,bottom:105};
  const x=d3.scaleBand().domain(BTT.quarters).range([m.left,width-m.right]).padding(.15);
  const y=d3.scaleLinear().range([height-m.bottom,m.top]);
  function chart(selector,data){
    rows=data;
    root=d3.select(selector).append('svg').attr('viewBox',`0 0 ${width} ${height}`).attr('class','chart-svg').attr('role','img').attr('aria-label','Quarterly counts of distinct violations by type from 2021 through 2025');
    root.append('g').attr('class','y-axis').attr('transform',`translate(${m.left},0)`);
    root.append('g').attr('transform',`translate(0,${height-m.bottom})`).call(d3.axisBottom(x)).selectAll('text').attr('transform','rotate(-40)').attr('text-anchor','end');
    root.append('text').attr('class','axis-title').attr('x',m.left).attr('y',36).text('Distinct violations');
    const legend=root.append('g').selectAll('g').data(BTT.types).join('g').attr('transform',(d,i)=>`translate(${m.left+i*300},0)`);
    legend.append('rect').attr('y',3).attr('width',12).attr('height',12).attr('fill',(d,i)=>BTT.colors[i]);
    legend.append('text').attr('x',18).attr('y',14).text(d=>d);
    quarterBrush(root,x,dispatcher,350);chart.update({states:[],sizes:[],types:[]});dispatcher.on('selectionUpdated.quarter',f=>chart.update(f));return chart;
  }
  chart.update=f=>{
    const values=BTT.quarterSummary(rows,f);
    // Retain every quarter as brush context while the total describes the selected interval.
    for (const value of values) {
      for (const type of BTT.types) if (f.types.length && !f.types.includes(type)) value[type]=0;
    }
    const total=d3.sum(values.filter(d=>inQuarterRange(d.quarter,f.quarters)),d=>d3.sum(BTT.types,t=>d[t]));
    y.domain([0,d3.max(values,d=>d3.sum(BTT.types,t=>d[t]))||1]).nice();
    root.select('.y-axis').call(d3.axisLeft(y).ticks(5).tickFormat(d3.format('~s')));
    const series=d3.stack().keys(BTT.types)(values);
    const layers=root.selectAll('.quarter-layer').data(series,d=>d.key).join('g').attr('class','quarter-layer').attr('fill',(d,i)=>BTT.colors[i]);
    layers.selectAll('rect').data(d=>d.map(v=>Object.assign(v,{type:d.key}))).join('rect').attr('x',d=>x(d.data.quarter))
      .attr('opacity',d=>inQuarterRange(d.data.quarter,f.quarters)?1:.25).attr('y',d=>y(d[1])).attr('width',x.bandwidth()).attr('height',d=>Math.max(0,y(d[0])-y(d[1])))
      .attr('tabindex',d=>d[1]>d[0]?0:null).attr('aria-label',d=>`${d.data.quarter}, ${d.type}: ${d[1]-d[0]} violations`)
      .on('mouseenter focus',(e,d)=>BTT.tip(e,`${d.data.quarter} · ${d.type}: ${(d[1]-d[0]).toLocaleString()} distinct violations beginning this quarter.`)).on('mouseleave blur',BTT.hideTip);
    root.selectAll('.empty-note').data(values.some(d=>BTT.types.some(t=>d[t]))?[]:[null]).join('text').attr('class','empty-note').attr('x',width/2).attr('y',height/2).attr('text-anchor','middle').text('No recorded violations for this selection.');
    d3.select('#quarter-summary').text(`${total.toLocaleString()} distinct violations · ${f.states.length?f.states.join(', '):'all available jurisdictions'} · ${f.sizes.length?f.sizes.join(', '):'all system sizes'} · ${f.quarters?f.quarters.join(' through '):'2021–2025'}`);
  };
  chart.selectionDispatcher=function(v){if(!arguments.length)return dispatcher;dispatcher=v;return chart;};
  return chart;
}
