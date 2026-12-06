/* global d3 */
// Shared definitions and pure aggregations. Percentages use sums, never averages of percentages.
const BTT = (() => {
  const sizes = ['Very small (1-500)', 'Small (501-3,300)', 'Medium (3,301-10,000)', 'Large (10,001-100,000)', 'Very large (100,000+)', 'Unknown'];
  const types = ['Health-based', 'Monitoring & reporting', 'Other (public notice, etc.)'];
  const colors = ['var(--category-health)', 'var(--category-monitoring)', 'var(--category-other)'];
  const quarters = Array.from({length:20}, (_,i) => `${2021+Math.floor(i/4)}-Q${i%4+1}`);
  const blue = d3.scaleThreshold().domain([10,20,30,40]).range(['var(--share-1)', 'var(--share-2)', 'var(--share-3)', 'var(--share-4)', 'var(--share-5)']);
  const stateMatch = (d, f) => !f.states.length || f.states.includes(d.state);
  function sizeSummary(rows, f) {
    return sizes.map(size => {
      const group = rows.filter(d => stateMatch(d,f) && d.size_class === size);
      const systems = d3.sum(group,d=>+d.systems), health = d3.sum(group,d=>+d.systems_health_based);
      return {size,systems,health,percent:systems ? 100*health/systems : null};
    });
  }
  function quarterSummary(rows, f) {
    const groups = new Map(quarters.map(quarter=>[quarter,{quarter,...Object.fromEntries(types.map(t=>[t,0]))}]));
    rows.filter(d=>stateMatch(d,f) && (!f.sizes.length || f.sizes.includes(d.size_class)))
      .forEach(d=>{const row=groups.get(d.quarter); if(row && types.includes(d.violation_type)) row[d.violation_type]+=+d.violations;});
    return Array.from(groups.values());
  }
  function watchWidth(node, layout) {
    let lastWidth = 0;
    function measure() {
      const width = Math.floor(node.getBoundingClientRect().width);
      if (width > 0 && width !== lastWidth) {
        lastWidth = width;
        layout(width);
      }
    }
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    return () => observer.disconnect();
  }
  function tip(event, text) {
    const box=event.currentTarget.getBoundingClientRect();
    d3.select('body').selectAll('.chart-tooltip').data([null]).join('div')
      .attr('class','vis-tooltip chart-tooltip').attr('role','tooltip').property('hidden',false).text(text)
      .style('opacity',1).style('left',`${Math.min(event.pageX || box.left+scrollX,scrollX+innerWidth-300)}px`)
      .style('top',`${(event.pageY || box.top+scrollY)+18}px`);
  }
  function hideTip(){d3.selectAll('.chart-tooltip').property('hidden',true).style('opacity',0);}
  return {sizes,types,colors,quarters,blue,stateMatch,sizeSummary,quarterSummary,watchWidth,tip,hideTip};
})();
