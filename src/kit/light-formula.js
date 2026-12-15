// These lighting calculations are the same in every material. Three can
// compile a named TSL function once per device. Pass *all* live values as
// arguments. Capturing a material, uniform or texture here would bind
// the first material's data on subsequent builds.
import { Fn } from 'three/tsl';

export function formula(name, type, parameters, calculate) {
  const inputs = Object.entries(parameters).map(([name, type]) => ({ name, type }));
  const fn = Fn(calculate).setLayout({ name, type, inputs });
  return (...args) => import.meta.env?.DEV && formula.inline ? calculate(args) : fn(...args);
}
