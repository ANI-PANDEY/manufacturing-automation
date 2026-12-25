import React, { useMemo, useState } from 'react';
import indiaMap from '@svg-maps/india';
import { MapPin, Building2, Users, X } from 'lucide-react';

// Official Indian GST 2-digit State Code -> @svg-maps/india location ID
const GST_STATE_CODE_TO_ID = {
  '01': 'jk',
  '02': 'hp',
  '03': 'pb',
  '04': 'ch',
  '05': 'ut',
  '06': 'hr',
  '07': 'dl',
  '08': 'rj',
  '09': 'up',
  '10': 'br',
  '11': 'sk',
  '12': 'ar',
  '13': 'nl',
  '14': 'mn',
  '15': 'mz',
  '16': 'tr',
  '17': 'ml',
  '18': 'as',
  '19': 'wb',
  '20': 'jh',
  '21': 'or',
  '22': 'ct',
  '23': 'mp',
  '24': 'gj',
  '25': 'dd',
  '26': 'dn',
  '27': 'mh',
  '29': 'ka',
  '30': 'ga',
  '31': 'ld',
  '32': 'kl',
  '33': 'tn',
  '34': 'py',
  '35': 'an',
  '36': 'tg',
  '37': 'ap',
  '38': 'jk', // Ladakh mapped to J&K region in map
};

// State names, aliases, and major industrial cities -> @svg-maps/india location ID
const KEYWORD_TO_STATE_ID = [
  ['andaman', 'an'],
  ['andhra pradesh', 'ap'],
  ['visakhapatnam', 'ap'],
  ['vizag', 'ap'],
  ['vijayawada', 'ap'],
  ['guntur', 'ap'],
  ['tirupati', 'ap'],
  ['arunachal', 'ar'],
  ['assam', 'as'],
  ['guwahati', 'as'],
  ['bihar', 'br'],
  ['patna', 'br'],
  ['muzaffarpur', 'br'],
  ['gaya', 'br'],
  ['chandigarh', 'ch'],
  ['chhattisgarh', 'ct'],
  ['chattisgarh', 'ct'],
  ['raipur', 'ct'],
  ['bhilai', 'ct'],
  ['korba', 'ct'],
  ['bilaspur', 'ct'],
  ['dadra', 'dn'],
  ['daman', 'dd'],
  ['delhi', 'dl'],
  ['new delhi', 'dl'],
  ['goa', 'ga'],
  ['panaji', 'ga'],
  ['gujarat', 'gj'],
  ['ahmedabad', 'gj'],
  ['surat', 'gj'],
  ['vadodara', 'gj'],
  ['rajkot', 'gj'],
  ['vapi', 'gj'],
  ['ankleshwar', 'gj'],
  ['bhavnagar', 'gj'],
  ['jamnagar', 'gj'],
  ['morbi', 'gj'],
  ['gandhinagar', 'gj'],
  ['haryana', 'hr'],
  ['faridabad', 'hr'],
  ['gurugram', 'hr'],
  ['gurgaon', 'hr'],
  ['panipat', 'hr'],
  ['ambala', 'hr'],
  ['hisar', 'hr'],
  ['rohtak', 'hr'],
  ['sonipat', 'hr'],
  ['karnal', 'hr'],
  ['manesar', 'hr'],
  ['himachal', 'hp'],
  ['baddi', 'hp'],
  ['shimla', 'hp'],
  ['jammu', 'jk'],
  ['kashmir', 'jk'],
  ['srinagar', 'jk'],
  ['ladakh', 'jk'],
  ['jharkhand', 'jh'],
  ['ranchi', 'jh'],
  ['jamshedpur', 'jh'],
  ['dhanbad', 'jh'],
  ['bokaro', 'jh'],
  ['karnataka', 'ka'],
  ['bengaluru', 'ka'],
  ['bangalore', 'ka'],
  ['mysuru', 'ka'],
  ['mysore', 'ka'],
  ['hubli', 'ka'],
  ['belagavi', 'ka'],
  ['mangalore', 'ka'],
  ['kerala', 'kl'],
  ['kochi', 'kl'],
  ['ernakulam', 'kl'],
  ['thiruvananthapuram', 'kl'],
  ['kozhikode', 'kl'],
  ['thrissur', 'kl'],
  ['lakshadweep', 'ld'],
  ['madhya pradesh', 'mp'],
  ['indore', 'mp'],
  ['bhopal', 'mp'],
  ['jabalpur', 'mp'],
  ['gwalior', 'mp'],
  ['ujjain', 'mp'],
  ['pithampur', 'mp'],
  ['maharashtra', 'mh'],
  ['mumbai', 'mh'],
  ['pune', 'mh'],
  ['nagpur', 'mh'],
  ['thane', 'mh'],
  ['nashik', 'mh'],
  ['aurangabad', 'mh'],
  ['kolhapur', 'mh'],
  ['navi mumbai', 'mh'],
  ['bhiwandi', 'mh'],
  ['solapur', 'mh'],
  ['manipur', 'mn'],
  ['meghalaya', 'ml'],
  ['shillong', 'ml'],
  ['mizoram', 'mz'],
  ['nagaland', 'nl'],
  ['odisha', 'or'],
  ['orissa', 'or'],
  ['bhubaneswar', 'or'],
  ['cuttack', 'or'],
  ['rourkela', 'or'],
  ['puducherry', 'py'],
  ['pondicherry', 'py'],
  ['punjab', 'pb'],
  ['ludhiana', 'pb'],
  ['jalandhar', 'pb'],
  ['amritsar', 'pb'],
  ['mohali', 'pb'],
  ['patiala', 'pb'],
  ['rajasthan', 'rj'],
  ['jaipur', 'rj'],
  ['jodhpur', 'rj'],
  ['udaipur', 'rj'],
  ['kota', 'rj'],
  ['bhiwadi', 'rj'],
  ['ajmer', 'rj'],
  ['alwar', 'rj'],
  ['sikkim', 'sk'],
  ['tamil nadu', 'tn'],
  ['tamilnadu', 'tn'],
  ['chennai', 'tn'],
  ['coimbatore', 'tn'],
  ['madurai', 'tn'],
  ['hosur', 'tn'],
  ['salem', 'tn'],
  ['tiruppur', 'tn'],
  ['trichy', 'tn'],
  ['telangana', 'tg'],
  ['hyderabad', 'tg'],
  ['secunderabad', 'tg'],
  ['warangal', 'tg'],
  ['tripura', 'tr'],
  ['uttar pradesh', 'up'],
  ['noida', 'up'],
  ['greater noida', 'up'],
  ['ghaziabad', 'up'],
  ['kanpur', 'up'],
  ['lucknow', 'up'],
  ['agra', 'up'],
  ['meerut', 'up'],
  ['varanasi', 'up'],
  ['prayagraj', 'up'],
  ['gorakhpur', 'up'],
  ['aligarh', 'up'],
  ['moradabad', 'up'],
  ['uttarakhand', 'ut'],
  ['dehradun', 'ut'],
  ['haridwar', 'ut'],
  ['rudrapur', 'ut'],
  ['roorkee', 'ut'],
  ['west bengal', 'wb'],
  ['kolkata', 'wb'],
  ['howrah', 'wb'],
  ['durgapur', 'wb'],
  ['asansol', 'wb'],
  ['siliguri', 'wb'],
];

const STATE_NAME_BY_ID = indiaMap.locations.reduce((acc, loc) => {
  acc[loc.id] = loc.name;
  return acc;
}, {});

const resolveTenantStateId = (tenant) => {
  const locationText = `${tenant.city_state || ''} ${tenant.address || ''}`.toLowerCase();

  if (locationText.trim()) {
    for (const [keyword, stateId] of KEYWORD_TO_STATE_ID) {
      if (locationText.includes(keyword)) {
        return stateId;
      }
    }
  }

  const gst = String(tenant.gst_number || '').trim();
  if (gst.length >= 2) {
    const prefix = gst.slice(0, 2);
    if (GST_STATE_CODE_TO_ID[prefix]) {
      return GST_STATE_CODE_TO_ID[prefix];
    }
  }

  const code = String(tenant.state_code || '').trim().padStart(2, '0');
  if (GST_STATE_CODE_TO_ID[code]) {
    return GST_STATE_CODE_TO_ID[code];
  }

  return 'mh';
};

const getHeatColor = (count, maxCount) => {
  if (!count || maxCount <= 0) return null;
  const ratio = count / maxCount;
  if (ratio >= 0.8) return '#047857'; // emerald-700
  if (ratio >= 0.55) return '#059669'; // emerald-600
  if (ratio >= 0.35) return '#10b981'; // emerald-500
  if (ratio >= 0.15) return '#34d399'; // emerald-400
  return '#6ee7b7'; // emerald-300
};

const IndiaGeoDistribution = ({ tenants = [] }) => {
  const [metricMode, setMetricMode] = useState('tenants'); // 'tenants' | 'users'
  const [hoveredStateId, setHoveredStateId] = useState(null);
  const [selectedStateId, setSelectedStateId] = useState(null);

  const { stateStats, totalCount, maxCount, activeStatesCount } = useMemo(() => {
    const map = new Map();

    tenants.forEach((tenant) => {
      const stateId = resolveTenantStateId(tenant);
      const stateName = STATE_NAME_BY_ID[stateId] || 'Other';
      const weight = metricMode === 'users' ? Math.max(Number(tenant.userCount) || 1, 1) : 1;

      if (!map.has(stateId)) {
        map.set(stateId, {
          id: stateId,
          name: stateName,
          count: 0,
          tenantCount: 0,
          userCount: 0,
          companies: [],
        });
      }

      const entry = map.get(stateId);
      entry.count += weight;
      entry.tenantCount += 1;
      entry.userCount += Math.max(Number(tenant.userCount) || 1, 1);
      entry.companies.push({
        id: tenant._id || tenant.id,
        name: tenant.company_name,
        city: tenant.city_state,
        status: tenant.status,
      });
    });

    const list = Array.from(map.values()).sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
    const total = list.reduce((sum, item) => sum + item.count, 0);
    const max = list.length > 0 ? list[0].count : 0;

    return {
      stateStats: list,
      totalCount: total,
      maxCount: max,
      activeStatesCount: list.length,
    };
  }, [tenants, metricMode]);

  const statsById = useMemo(() => {
    const lookup = {};
    stateStats.forEach((s) => {
      lookup[s.id] = s;
    });
    return lookup;
  }, [stateStats]);

  const activeInspectId = hoveredStateId || selectedStateId;
  const activeInspectData = activeInspectId ? statsById[activeInspectId] : null;
  const activeInspectName = activeInspectId ? STATE_NAME_BY_ID[activeInspectId] : null;

  return (
    <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 sm:p-6 shadow-sm">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-5">
        <div>
          <div className="flex items-center gap-2">
            <h2 className="text-base sm:text-lg font-black tracking-tight text-slate-900 dark:text-white">
              Distribution by Geography
            </h2>
          </div>
          <div className="flex flex-wrap items-center gap-3 mt-1 text-xs">
            <span className="font-bold text-slate-500 dark:text-slate-400">
              <span className="text-emerald-600 dark:text-emerald-400 font-black">{totalCount}</span>{' '}
              {metricMode === 'users' ? 'total users' : 'total manufacturers'}
            </span>
            <span className="font-bold text-slate-500 dark:text-slate-400">
              <span className="text-indigo-600 dark:text-indigo-400 font-black">{activeStatesCount}</span>{' '}
              {activeStatesCount === 1 ? 'state' : 'states'}
            </span>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <div className="inline-flex rounded-xl bg-slate-100 dark:bg-slate-800 p-1 border border-slate-200 dark:border-slate-700">
            <button
              type="button"
              onClick={() => setMetricMode('tenants')}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-[11px] font-bold transition cursor-pointer ${
                metricMode === 'tenants'
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                  : 'text-slate-500 dark:text-slate-400 hover:text-slate-700 dark:hover:text-slate-200'
              }`}
            >
              <Building2 className="w-3.5 h-3.5" />
              <span>Clients</span>
            </button>
            <button
              type="button"
              onClick={() => setMetricMode('users')}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-[11px] font-bold transition cursor-pointer ${
                metricMode === 'users'
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                  : 'text-slate-500 dark:text-slate-400 hover:text-slate-700 dark:hover:text-slate-200'
              }`}
            >
              <Users className="w-3.5 h-3.5" />
              <span>Users</span>
            </button>
          </div>

          <div className="w-9 h-9 rounded-xl bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 flex items-center justify-center border border-emerald-500/20 shrink-0">
            <MapPin className="w-4 h-4" />
          </div>
        </div>
      </div>

      {/* Main Content: Table Left + India Map Right */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left: States Breakdown Table */}
        <div className="lg:col-span-6 border border-slate-200/80 dark:border-slate-800 rounded-xl overflow-hidden">
          <div className="max-h-[340px] overflow-y-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead className="sticky top-0 z-10 bg-slate-50 dark:bg-slate-950/90 border-b border-slate-200 dark:border-slate-800 text-[10px] font-black uppercase tracking-wider text-slate-500">
                <tr>
                  <th className="py-3 px-4">States</th>
                  <th className="py-3 px-4 text-right">
                    {metricMode === 'users' ? 'Users' : 'Clients'}
                  </th>
                  <th className="py-3 px-4 text-right">Proportion %</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                {stateStats.length === 0 ? (
                  <tr>
                    <td colSpan={3} className="py-10 text-center text-slate-400">
                      No geographical data available yet.
                    </td>
                  </tr>
                ) : (
                  stateStats.map((row) => {
                    const pct = totalCount > 0 ? ((row.count / totalCount) * 100).toFixed(2) : '0.00';
                    const isHighlighted = hoveredStateId === row.id || selectedStateId === row.id;

                    return (
                      <tr
                        key={row.id}
                        onMouseEnter={() => setHoveredStateId(row.id)}
                        onMouseLeave={() => setHoveredStateId(null)}
                        onClick={() => setSelectedStateId((prev) => (prev === row.id ? null : row.id))}
                        className={`transition cursor-pointer ${
                          isHighlighted
                            ? 'bg-emerald-50/90 dark:bg-emerald-950/30'
                            : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
                        }`}
                      >
                        <td className="py-3 px-4">
                          <div className="flex items-center gap-2">
                            <span
                              className="w-2.5 h-2.5 rounded-full shrink-0"
                              style={{ backgroundColor: getHeatColor(row.count, maxCount) || '#10b981' }}
                            />
                            <span className="font-bold text-slate-800 dark:text-slate-100">
                              {row.name}
                            </span>
                          </div>
                        </td>
                        <td className="py-3 px-4 text-right font-black text-slate-900 dark:text-white tabular-nums">
                          {row.count}
                        </td>
                        <td className="py-3 px-4 text-right">
                          <div className="inline-flex flex-col items-end gap-1 min-w-[72px]">
                            <span className="font-mono text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                              {pct} %
                            </span>
                            <div className="w-16 h-1.5 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                              <div
                                className="h-full rounded-full bg-emerald-500 transition-all duration-300"
                                style={{ width: `${Math.min(100, Number(pct))}%` }}
                              />
                            </div>
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>

          {/* Selected / Hovered State Company List Footer */}
          {selectedStateId && statsById[selectedStateId] && (
            <div className="bg-emerald-50/70 dark:bg-emerald-950/30 border-t border-emerald-200/80 dark:border-emerald-800/50 px-4 py-3">
              <div className="flex items-center justify-between gap-2 mb-1.5">
                <p className="text-[11px] font-black text-emerald-800 dark:text-emerald-300 uppercase tracking-wide">
                  {statsById[selectedStateId].name} ({statsById[selectedStateId].tenantCount}{' '}
                  {statsById[selectedStateId].tenantCount === 1 ? 'Company' : 'Companies'})
                </p>
                <button
                  type="button"
                  onClick={() => setSelectedStateId(null)}
                  className="text-slate-400 hover:text-slate-700 dark:hover:text-white cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {statsById[selectedStateId].companies.map((c) => (
                  <span
                    key={c.id}
                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-white dark:bg-slate-900 border border-emerald-200 dark:border-emerald-800/60 text-[11px] font-semibold text-slate-700 dark:text-slate-200"
                  >
                    {c.name}
                    {c.city ? <span className="text-slate-400 text-[10px]">({c.city})</span> : null}
                  </span>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Right: Interactive India Map */}
        <div className="lg:col-span-6 relative bg-slate-50/70 dark:bg-slate-950/50 border border-slate-200/70 dark:border-slate-800 rounded-xl p-4 flex flex-col items-center justify-center min-h-[340px]">
          {/* Heat Legend (0 -> max) */}
          <div className="w-full flex items-center justify-between gap-2 mb-2">
            <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
              India Coverage Map
            </span>
            <div className="flex items-center gap-1.5 text-[10px] font-bold text-slate-500 dark:text-slate-400">
              <span>0</span>
              <div className="flex items-center gap-0.5">
                <span className="w-3.5 h-2.5 rounded-sm bg-slate-200 dark:bg-slate-800 inline-block" />
                <span className="w-3.5 h-2.5 rounded-sm bg-emerald-300 inline-block" />
                <span className="w-3.5 h-2.5 rounded-sm bg-emerald-400 inline-block" />
                <span className="w-3.5 h-2.5 rounded-sm bg-emerald-500 inline-block" />
                <span className="w-3.5 h-2.5 rounded-sm bg-emerald-700 inline-block" />
              </div>
              <span>{maxCount}</span>
            </div>
          </div>

          {/* Floating Tooltip */}
          {activeInspectName && (
            <div className="absolute bottom-3 left-3 right-3 sm:right-auto sm:min-w-[210px] z-20 pointer-events-none bg-slate-900/95 dark:bg-slate-800/95 text-white rounded-xl px-3.5 py-2.5 shadow-xl border border-slate-700/80 backdrop-blur-sm">
              <div className="flex items-center justify-between gap-3">
                <span className="text-xs font-black">{activeInspectName}</span>
                <span className="text-[11px] font-black text-emerald-400">
                  {activeInspectData ? activeInspectData.count : 0}{' '}
                  {metricMode === 'users' ? 'users' : 'clients'}
                </span>
              </div>
              {activeInspectData ? (
                <p className="text-[10px] text-slate-300 mt-1 truncate">
                  {activeInspectData.companies.slice(0, 2).map((c) => c.name).join(', ')}
                  {activeInspectData.companies.length > 2
                    ? ` +${activeInspectData.companies.length - 2} more`
                    : ''}
                </p>
              ) : (
                <p className="text-[10px] text-slate-400 mt-0.5">No registered users yet</p>
              )}
            </div>
          )}

          {/* SVG Map */}
          <svg
            viewBox={indiaMap.viewBox}
            className="w-full max-w-[330px] h-auto max-h-[310px] select-none drop-shadow-sm"
            role="img"
            aria-label="India User Distribution Map"
          >
            {indiaMap.locations.map((loc) => {
              const stat = statsById[loc.id];
              const count = stat ? stat.count : 0;
              const heatFill = getHeatColor(count, maxCount);
              const isActive = hoveredStateId === loc.id || selectedStateId === loc.id;

              return (
                <path
                  key={loc.id}
                  d={loc.path}
                  name={loc.name}
                  onMouseEnter={() => setHoveredStateId(loc.id)}
                  onMouseLeave={() => setHoveredStateId(null)}
                  onClick={() => {
                    if (count > 0) {
                      setSelectedStateId((prev) => (prev === loc.id ? null : loc.id));
                    }
                  }}
                  style={{
                    fill: heatFill || undefined,
                  }}
                  className={`transition-all duration-200 stroke-[0.9] ${
                    count > 0 ? 'cursor-pointer' : 'cursor-default'
                  } ${
                    !heatFill
                      ? 'fill-slate-200/80 dark:fill-slate-800 hover:fill-slate-300 dark:hover:fill-slate-700'
                      : 'hover:opacity-90'
                  } ${
                    isActive
                      ? 'stroke-slate-900 dark:stroke-white stroke-[1.8]'
                      : 'stroke-white dark:stroke-slate-950'
                  }`}
                />
              );
            })}
          </svg>
        </div>
      </div>
    </div>
  );
};

export default IndiaGeoDistribution;
