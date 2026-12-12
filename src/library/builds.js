// Keep the stored (role, system, variant) address intact. A keystone can
// have several purchase orders, but it gets just one tab on its lane.
function preferred(rows, active) {
  return rows.find(row=>row===active)
    ?? rows.find(row=>row.variant===active?.variant)
    ?? rows.find(row=>row.variant==='standard')
    ?? rows[0];
}

export function resolveBuilds(builds, parts=[]) {
  const [role=builds[0]?.role,system,variant]=parts;
  const lane=builds.filter(row=>row.role===role);
  const exact=lane.filter(row=>(system===undefined || row.system===system)
    && (variant===undefined || row.variant===variant));
  const active=parts.length<=3 ? preferred(exact) : undefined;
  const roles=[...new Set(builds.map(row=>row.role))].map(key=>
    preferred(builds.filter(row=>row.role===key),role===key ? active : undefined));
  const groups=new Map();
  for(const row of lane) {
    const id=String(row.primary?.[0] ?? 'missing-'+row.system);
    if(!groups.has(id)) groups.set(id,[]);
    groups.get(id).push(row);
  }
  const choices=[...groups.values()].map(rows=>preferred(rows,active));
  const variants=active ? [...groups.values()].find(group=>group.includes(active)) : [];
  // Different keystones on the same lane may recommend different summoners.
  // Keep those alternatives separate from the selected loadout.
  const combinations=new Set();
  const otherSpells=[];
  for(const row of active ? [active,...choices,...lane] : []) {
    const sets=row.spellSets?.length?row.spellSets:[{spells:row.spells,condition:row.spellCondition}];
    for(const [index,{spells,condition}] of sets.entries()){
      if(!spells?.length)continue;
      const key=[...spells].sort().join('/')+(row.spellSets?'@'+condition:'');
      if(combinations.has(key))continue;
      combinations.add(key);
      if(row!==active||index>0)otherSpells.push(row.spellSets?{...row,spells,spellCondition:condition,samePlan:row===active}:row);
    }
  }
  return {active,roles,choices,variants,otherSpells};
}

export function keystoneName(build, runes) {
  const id=String(build.primary?.[0] ?? '');
  return runes.get(id)?.name?.replace(/^召唤[：:]\s*/, '') || (id ? '未知基石 '+id : '未记录基石');
}
