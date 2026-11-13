/* global d3, stateMap, sizeChart, quarterChart, systemSearch */
(() => {
  const dispatcher=d3.dispatch('selectionUpdated','filterChanged');
  let filters={states:[],sizes:[],types:[],quarters:null,pwsid:null};
  Promise.all([d3.csv('data/states.csv',d3.autoType),d3.csv('data/counties.csv',d3.autoType),d3.json('data/geo/counties-10m.json'),d3.csv('data/state_size.csv',d3.autoType),d3.csv('data/state_quarter_type.csv',d3.autoType)])
  .then(([states,counties,us,sizes,quarters])=>{
    // The map's state-array API is adapted here to the full shared filter object.
    const mapEvents=d3.dispatch('selectionUpdated');
    const map=stateMap().selectionDispatcher(mapEvents).countyData(new Map(counties.map(d=>[String(d.fips).padStart(5,'0'),d])))('#state-map',states,us);
    const size=sizeChart().selectionDispatcher(dispatcher)('#size-chart',sizes);
    const quarter=quarterChart().selectionDispatcher(dispatcher)('#quarter-chart',quarters);
    const search=systemSearch().selectionDispatcher(dispatcher)('#system-search');
    function update(patch){
      filters={...filters,...patch};
      map.updateSelection(filters.states.filter(s=>states.some(d=>d.state===s)));
      dispatcher.call('selectionUpdated',null,{...filters,states:[...filters.states],sizes:[...filters.sizes]});
      d3.select('#selection-status').text(`States: ${filters.states.join(', ')||'all available jurisdictions'} · Sizes: ${filters.sizes.join(', ')||'all'}${filters.pwsid?' · System: '+filters.pwsid:''}`);
      d3.select('#map-reset').property('disabled',!filters.states.length&&!filters.sizes.length&&!filters.pwsid);
    }
    dispatcher.on('filterChanged.controller',update);
    mapEvents.on('selectionUpdated.controller',states=>update({states,pwsid:null}));
    d3.select('#map-reset').on('click',()=>update({states:[],sizes:[],types:[],quarters:null,pwsid:null}));
    update({});
    window.behindTheTap={map,size,quarter,search,dispatcher,getFilters:()=>({...filters})};
  }).catch(error=>{console.error(error);d3.select('#selection-status').text('The dashboard could not load its data. Refresh the page or check the local server.');});
})();
