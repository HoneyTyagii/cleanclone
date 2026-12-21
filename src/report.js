import Ajv from 'ajv/dist/2020.js'
import schema from './doctor.schema.json' with { type: 'json' }
import { digest } from './manifest.js'
import { doctorReport } from './evidence.js'

const validate = new Ajv().compile(schema)
export function consistent(report, approval) {
  return doctorReport(report, approval, validate, digest)
}
