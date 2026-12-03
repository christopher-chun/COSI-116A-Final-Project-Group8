/* global d3, BTT */
function systemSearch(map){
  const rows = map.systemsData();
  let dispatcher, input, results, message, filters={states:[],sizes:[]}, detailVersion=0, selectedSystem;
  const stateFiles=new Map();
  const states = new Set(rows.map(row => row.state));
  const cityHint = 'Type at least two characters. Add a state to narrow the results.';

  function choose(target) {
    selectedSystem = target.pwsid ? target : null;
    dispatcher.call('filterChanged', chart, {states:[target.state], pwsid:target.pwsid || null});
    input.property('value', target.fullname || target.name);
    results.selectAll('*').remove();
    message.text(target.pwsid ? `Selected ${target.name} (${target.pwsid}). Records are shown below.`
      : `Selected ${target.fullname}, ${target.state}.`);
    map.locateResult(target);
  }

  function render(){
    results.selectAll('*').remove();
    const raw = input.property('value').trim();
    const qualified = raw.match(/^(.+?)(?:,\s*|\s+)([a-z]{2})$/i);
    const state = qualified && states.has(qualified[2].toUpperCase()) ? qualified[2].toUpperCase() : null;
    const q = (state ? qualified[1].trim() : raw).toLowerCase();
    if (q.length < 2) { message.text(cityHint); return []; }
    const scope = state ? [state] : filters.states;
    const matchingSystems = rows.filter(d => (!filters.sizes.length || filters.sizes.includes(d.size_class))
      && (d.name.toLowerCase().includes(q) || d.pwsid.toLowerCase().includes(q)));
    let systems = scope.length ? matchingSystems.filter(d => scope.includes(d.state)) : matchingSystems;
    let places = map.findPlaces(q, scope);
    const expand = !state && scope.length && !systems.length && !places.length;
    if (expand) {
      systems = matchingSystems;
      places = map.findPlaces(q, []);
    }
    function rank(d) {
      if (d.pwsid?.toLowerCase() === q) return 4;
      if (d.fullname && [d.name, d.fullname].some(n => n.toLowerCase() === q)) return 3;
      if (d.name.toLowerCase() === q) return 2;
      return d.name.toLowerCase().startsWith(q) ? 1 : 0;
    }
    const compare = (a,b) => rank(b) - rank(a) || a.name.localeCompare(b.name) || a.state.localeCompare(b.state);
    const choices = [...places, ...systems.sort(compare).slice(0,10)].sort(compare);
    results.selectAll('li').data(choices).join('li').append('button').attr('type','button')
      .text(d => d.pwsid ? `${d.name} — ${d.state} · ${d.pwsid}` : `${d.fullname} — ${d.county}, ${d.state} · Municipality`)
      .on('click', (event,d) => choose(d));
    if (!choices.length) message.text('No matching places or systems. Try another name or state.');
    else message.text(expand ? 'Showing matches in other states. Choose a result to zoom there.' : 'Choose a result to zoom the map.');
    // Only submit directly when the best exact match is unique, or just one result exists.
    const best = choices.filter(d => rank(d) >= 2 && rank(d) === rank(choices[0]));
    return best.length ? best : choices;
  }
  async function showDetails(system){
    const version=++detailVersion,host=d3.select('#system-records'); host.text('');
    host.append('h3').text(`${system.name} · ${system.state} · ${system.pwsid}`);
    host.append('p').text(`${Number(system.population_served).toLocaleString()} people reported served · ${system.primary_source} · ${Number(system.violations).toLocaleString()} violations beginning 2021–2025`);
    const status=host.append('p').attr('role','status').text('Loading recorded violations…');
    try{
      if(!stateFiles.has(system.state)) stateFiles.set(system.state,d3.csv(`data/violations/${encodeURIComponent(system.state)}.csv`).catch(e=>{stateFiles.delete(system.state);throw e;}));
      const allRecords=(await stateFiles.get(system.state)).filter(d=>d.pwsid===system.pwsid).sort((a,b)=>b.begin.localeCompare(a.begin)||a.violation_id.localeCompare(b.violation_id));
      if(version!==detailVersion)return;
      const records=allRecords.filter(row => {
        const month=Number(row.begin.slice(5,7));
        const quarter=row.begin.slice(0,4)+'-Q'+Math.ceil(month/3);
        return (!filters.types.length || filters.types.includes(row.violation_type)) && inQuarterRange(quarter,filters.quarters);
      });
      if(allRecords.length && !records.length){status.text('No records match the selected types and quarters. Remove a filter to see more.');return;}
      if(!records.length){status.text('No violations beginning in 2021–2025 are recorded for this system in the supplied extract. This does not establish current water safety.');return;}
      const reversed=records.filter(d=>d.end && d.begin && d.end<d.begin).length;
      if(reversed) host.append('p').text(`${reversed} record(s) have an end date before the begin date in the source. Dates are preserved for review.`);
      let page=0;
      host.append('p').text('Each row shows a violation ID. A line connects its recorded dates. A dot alone marks a single day or a start with no usable end. Dates and categories appear in the table.');
      const timeline=host.append('div').attr('class','timeline');
      const table=host.append('table').attr('class','records-table');
      table.append('caption').text('Recorded violations — missing end dates mean no end date is recorded, not a confirmed current hazard.');
      table.append('thead').append('tr').selectAll('th').data(['Began','Ended','Type','Status','Violation ID']).join('th').attr('scope','col').text(d=>d);
      const body=table.append('tbody');
      const controls=host.append('div').attr('class','record-controls');
      const prev=controls.append('button').attr('type','button').text('Previous 25').on('click',()=>{page--;renderPage();});
      const next=controls.append('button').attr('type','button').text('Next 25').on('click',()=>{page++;renderPage();});
      function renderPage(){const start=page*25;status.text(`Showing ${start+1}–${Math.min(start+25,records.length)} of ${records.length} recorded violations.`);
        systemTimeline(timeline,records.slice(start,start+25));
        body.selectAll('tr').data(records.slice(start,start+25)).join('tr').selectAll('td').data(d=>[d.begin||'Not recorded',d.end||'Not recorded',d.violation_type,d.status||'Not recorded',d.violation_id]).join('td').text(d=>d);
        prev.property('disabled',page===0);next.property('disabled',start+25>=records.length);}
      renderPage();
    }catch(error){if(version===detailVersion){status.text('The violation records could not load. Choose the system again to retry.');}}
  }
  function chart(selector){
    const root=d3.select(selector);root.append('label').attr('for','system-query').text('Municipality, system name or PWSID');
    input=root.append('input').attr('id','system-query').attr('type','search').attr('autocomplete','off').attr('placeholder','Example: Brook Park or MN1580017').attr('aria-describedby','search-message');
    message=root.append('p').attr('id','search-message').attr('role','status').attr('class','status').text(cityHint);
    results=root.append('ul').attr('class','search-results').attr('aria-label','Matching municipalities and water systems');
    input.on('input', render).on('keydown', event => {
      if (event.key !== 'Enter' && event.key !== 'ArrowDown') return;
      event.preventDefault();
      const matches = render();
      if (event.key === 'Enter' && matches.length === 1) choose(matches[0]);
      else if (matches.length) {
        message.text('Choose the intended place or system. The state and county distinguish similar results.');
        results.select('button').node().focus();
      }
    });
    d3.select('#brook-park-example').on('click', () => {
      dispatcher.call('filterChanged', chart, {sizes:[], types:[], quarters:null});
      choose(rows.find(row => row.pwsid === 'MN1580017'));
    });
    dispatcher.on('selectionUpdated.search', f => {
      filters = f;
      d3.select(".search-tip").property("hidden", !f.pwsid);
      if (f.pwsid) {
        if (!selectedSystem || selectedSystem.pwsid !== f.pwsid) {
          selectedSystem = rows.find(r => r.pwsid === f.pwsid);
          if (selectedSystem) {
            input.property('value', selectedSystem.name);
            showDetails(selectedSystem);
          }
        } else {
          showDetails(selectedSystem);
        }
      } else {
        selectedSystem = null;
        detailVersion++;
        d3.select('#system-records').text('Choose a system to view its recorded violations.');
      }
      if (rows.length) render();
    });
    return chart;
  }
  chart.selectionDispatcher=function(v){if(!arguments.length)return dispatcher;dispatcher=v;return chart;};
  return chart;
}
