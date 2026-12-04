/* global d3, BTT */
function quarterChart() {
  let dispatcher,rows,root,width=1080,filters={states:[],sizes:[],types:[]};
  const height=330,m={left:65,right:20,top:45,bottom:90};
  const x=d3.scaleBand().domain(BTT.quarters).range([m.left,width-m.right]).padding(.15);
  const y=d3.scaleLinear().range([height-m.bottom,m.top]);
  function chart(selector,data){
    rows=data;
    const host = d3.select(selector);
    const key = host.append('ul').attr('class','quarter-legend').attr('aria-label','Violation categories');
    const items = key.selectAll('li').data(BTT.types).join('li');
    items.append('span').attr('aria-hidden','true').style('background',(_,i)=>BTT.colors[i]);
    items.append('span').text(type=>type);
    root=host.append('svg').attr('viewBox',`0 0 ${width} ${height}`).attr('class','chart-svg').attr('role','group').attr('aria-label','Quarterly counts of distinct violations by type from 2021 through 2025');
    root.append('g').attr('class','y-axis').attr('transform',`translate(${m.left},0)`);
    const xAxis = root.append('g').attr('transform',`translate(0,${height-m.bottom})`);
    const title = root.append('text').attr('class','axis-title').attr('y',15).text('Distinct violations');
    const resizeBrush = quarterBrush(root,x,dispatcher,height-34);
    BTT.watchWidth(host.node(), available => {
      width = Math.min(1080, available);
      const compact = width < 650;
      m.left = compact ? 39 : 65;
      x.range([m.left,width - 14]);
      root.attr('viewBox', `0 0 ${width} ${height}`);
      root.select('.y-axis').attr('transform', `translate(${m.left},0)`);
      const ticks = compact ? BTT.quarters.filter(q=>q.endsWith('Q1')) : BTT.quarters;
      xAxis.call(d3.axisBottom(x).tickValues(ticks).tickFormat(q => compact ? q.slice(0,4) : q));
      xAxis.selectAll('text').attr('transform', compact ? null : 'rotate(-40)').attr('text-anchor', compact ? 'middle' : 'end');
      title.attr('x',m.left);
      resizeBrush(height-34);
      chart.update(filters);
    });
    dispatcher.on('selectionUpdated.quarter',f=>chart.update(f));
    return chart;
  }
  chart.update=f=>{
    filters=f;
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
    // Compare only the visible categories and the active quarter range.
    const totals = values.filter(d=>inQuarterRange(d.quarter,f.quarters))
      .map(d=>({quarter:d.quarter, count:d3.sum(BTT.types,t=>d[t])}));
    const peak = d3.greatest(totals,d=>d.count);
    const annotation = root.selectAll('.quarter-peak').data(peak?.count ? [peak] : []).join(enter=>{
      const group = enter.append('g').attr('class','quarter-peak').attr('pointer-events','none');
      group.append('line');
      group.append('circle').attr('r',3);
      group.append('text');
      return group;
    });
    if (!annotation.empty()) {
      const center = x(peak.quarter) + x.bandwidth()/2;
      const alignRight = center > width/2;
      annotation.select('line').attr('x1',center).attr('x2',center).attr('y1',35).attr('y2',y(peak.count));
      annotation.select('circle').attr('cx',center).attr('cy',y(peak.count));
      annotation.select('text').attr('x',center + (alignRight ? -4 : 4)).attr('y',32)
        .attr('text-anchor',alignRight ? 'end' : 'start').text(`Peak ${peak.quarter} · ${peak.count.toLocaleString()}`);
    }
    root.selectAll('.empty-note').data(values.some(d=>BTT.types.some(t=>d[t]))?[]:[null]).join('text').attr('class','empty-note').attr('x',width/2).attr('y',height/2).attr('text-anchor','middle').text('No recorded violations for this selection.');
    const summary = d3.select('#quarter-summary').text('');
    summary.append('strong').text(`${total.toLocaleString()} distinct violations`);
    const scope = [f.states.join(', ') || 'all available jurisdictions', f.sizes.join(', ') || 'all system sizes',
      f.types.join(', ') || 'all categories', f.quarters ? f.quarters.join(' through ') : '2021–2025'];
    summary.append('span').text(' · ' + scope.join(' · '));
  };
  chart.selectionDispatcher=function(v){if(!arguments.length)return dispatcher;dispatcher=v;return chart;};
  return chart;
}
