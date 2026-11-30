import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const dir = path.dirname(fileURLToPath(import.meta.url))
const systems = ['seawater', 'fuel', 'hydraulic', 'electrical', 'hvac', 'steering']
const suppliers = ['HAN-OSL', 'ROT-WL', 'SGP-MW', 'DXB-AL']
const crit = ['A', 'B', 'C']
const rows = ['part_no,description,vessel_system,stock,unit_price,supplier,lead_days,criticality']
rows.push('SP-4412-B,impeller seawater pump stainless,seawater,4,3200,HAN-OSL,21,A')
rows.push('SP-4412-A,impeller seawater pump bronze,seawater,2,2100,HAN-OSL,21,A')
rows.push('SP-8801-G,gasket set auxiliary,fuel,18,85,ROT-WL,7,C')
rows.push('SP-2209-C,hydraulic hose 2m,hydraulic,9,140,ROT-WL,10,B')
rows.push('SP-1104,gland packing,seawater,30,12,SGP-MW,5,C')
for (let i = 0; i < 160; i++) {
  const pn = `SP-${String(1000 + i).padStart(4, '0')}-${String.fromCharCode(65 + (i % 26))}`
  const sys = systems[i % systems.length]
  const sup = suppliers[i % suppliers.length]
  rows.push(
    `${pn},spare ${sys} item ${i},${sys},${(i * 3) % 40},${50 + (i % 90) * 12},${sup},${5 + (i % 30)},${crit[i % 3]}`,
  )
}
fs.writeFileSync(path.join(dir, 'docs', 'parts_catalog.csv'), rows.join('\n'))
console.log('wrote', rows.length - 1, 'parts')
