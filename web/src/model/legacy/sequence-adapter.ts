// MIT. Legacy-shaped projection for frozen codecs and compatibility/parity aliases.
// The production editor reads/writes the modulator list directly.
import retired from "./sequence-descriptors.json";
import { Config } from "./model";
import type { Instrument } from "../instrument";
import type { Modulator, ParamDescriptor, ParamValue } from "../devices";
export const sequenceDescriptors = retired as ParamDescriptor[];
export const sequenceFields = [
 ["pulse_sequence", "pulse_steps", "pulse_duty_tick", 0, 3],
 ["pulse_volume_sequence", "pulse_volume_steps", "pulse_volume_tick", 0, 15],
 ["pulse_pitch_sequence", "pulse_pitch_steps", "pulse_pitch_tick", 8, 0],
 ["pulse_hi_pitch_sequence", "pulse_hi_pitch_steps", "pulse_hi_pitch_tick", 12, 0],
] as const;
export function sequenceValue(i: Instrument, id: string): ParamValue | undefined {
 const j = sequenceFields.findIndex(f => f.slice(0,3).includes(id as never));
 if (j < 0) return undefined;
 const [seq,len,rate,center,neutral] = sequenceFields[j];
 const mod = (i.state.params.modulators as Modulator[] | undefined)?.find(m => m.target === j+1);
 if (id === seq) {
  const tail = (i.inactive[id] as number[] | undefined)?.slice() ?? Array(64).fill((j === 0 && i.state.device === 5 ? 0 : neutral)+center);
  if (mod && mod.preset === undefined) mod.values.forEach((v,k) => tail[k] = v+center);
  else if ("modulators" in i.state.params) tail.fill((j===0 && i.state.device===5 ? 0 : neutral)+center,0,Number(i.inactive[len] ?? 1));
  return tail;
 }
 if (id === len) return mod?.values.length || i.inactive[id] as number || 1;
 return mod && "us" in mod.clock ? Math.max(0, Config.pulseTickMsOptions.indexOf(mod.clock.us/1000)) : i.inactive[rate] as number ?? 13;
}
