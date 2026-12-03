/* global d3, BTT */
function systemSearch(map){
  let dispatcher,systemsPromise,rows=[],input,results,message,filters={states:[],sizes:[]},timer,detailVersion=0,selectedSystem;
  const stateFiles=new Map();
  function loadSystems(){
    if(!systemsPromise){
      message.text('Loading the system index…');
      systemsPromise=d3.csv('data/systems.csv').then(data=>{rows=data;render();return data;}).catch(error=>{systemsPromise=null;message.text('Could not load systems. Focus the search field to retry.');throw error;});
    }
    return systemsPromise;
  }
  function render(){
    const q=input.property('value').trim().toLowerCase(); results.selectAll('*').remove();
    if(q.length<2){message.text('Enter at least two characters. Search by system name or PWSID.');return;}
    const matches=rows.filter(d=>BTT.stateMatch(d,filters)&&(!filters.sizes.length||filters.sizes.includes(d.size_class))&&(d.name.toLowerCase().includes(q)||d.pwsid.toLowerCase().includes(q)))
      .sort((a,b)=>(b.pwsid.toLowerCase()===q)-(a.pwsid.toLowerCase()===q)||a.name.localeCompare(b.name));
    const places=map.findPlaces(q,filters.states);
    message.text(places.length ? `Showing ${places.length} place results and ${Math.min(10,matches.length)} system results. Choose one to zoom the map.` : matches.length?`${matches.length.toLocaleString()} matches; showing up to 10. Use Tab to choose a result.`:'No matching systems in the selected states and sizes. Clear filters or try another name.');
    results.selectAll('li').data(matches.slice(0,10)).join('li').append('button').attr('type','button')
      .text(d=>`${d.name} — ${d.state} · ${d.pwsid}`).on('click',(e,d)=>{
        selectedSystem=d;dispatcher.call('filterChanged',chart,{states:[d.state],pwsid:d.pwsid});
        input.property('value',d.name);results.selectAll('*').remove();message.text(`Selected ${d.name} (${d.pwsid}). Records are shown below.`);
        map.locateResult(d);
      });
    results.selectAll('li.place').data(places).join('li').attr('class','place')
      .append('button').attr('type','button')
      .text(d => `${d.fullname} — ${d.county}, ${d.state} · Municipality`)
      .on('click', (event, place) => {
        dispatcher.call('filterChanged', chart, {states:[place.state], pwsid:null});
        input.property('value', place.fullname);
        results.selectAll('*').remove();
        message.text(`Selected ${place.fullname}, ${place.state}.`);
        map.locateResult(place);
      });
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
    message=root.append('p').attr('id','search-message').attr('role','status').attr('class','status').text('Enter at least two characters. Search by system name or PWSID.');
    results=root.append('ul').attr('class','search-results').attr('aria-label','Matching water systems');
    input.on('focus',()=>loadSystems().catch(()=>{})).on('input',()=>{clearTimeout(timer);timer=setTimeout(()=>loadSystems().then(render).catch(()=>{}),120);});
    dispatcher.on('selectionUpdated.search', f => {
      filters = f;
      if (f.pwsid) {
        if (!selectedSystem || selectedSystem.pwsid !== f.pwsid) {
          loadSystems().then(() => {
            selectedSystem = rows.find(r => r.pwsid === f.pwsid);
            if (selectedSystem) {
              input.property('value', selectedSystem.name);
              showDetails(selectedSystem);
            }
          }).catch(() => {});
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
