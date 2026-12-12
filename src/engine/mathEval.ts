/**
 * Safe, deterministic, zero-eval mathematical expression parser & evaluator
 * for local scientific plotting (Cartesian, Polar, Parametric) and tangents.
 */

type Token =
  | {type: 'number'; value: number}
  | {type: 'ident'; value: string}
  | {type: 'op'; value: string}
  | {type: 'lparen'}
  | {type: 'rparen'}
  | {type: 'comma'};

const CONSTANTS: Record<string, number> = {
  pi: Math.PI,
  tau: Math.PI * 2,
  e: Math.E,
  phi: (1 + Math.sqrt(5)) / 2,
};

const FUNCTIONS: Record<string, (...args: number[]) => number> = {
  sin: Math.sin,
  cos: Math.cos,
  tan: Math.tan,
  csc: (x) => 1 / Math.sin(x),
  sec: (x) => 1 / Math.cos(x),
  cot: (x) => 1 / Math.tan(x),
  asin: Math.asin,
  acos: Math.acos,
  atan: Math.atan,
  atan2: Math.atan2,
  sinh: Math.sinh,
  cosh: Math.cosh,
  tanh: Math.tanh,
  exp: Math.exp,
  ln: Math.log,
  log: Math.log10,
  log2: Math.log2,
  sqrt: Math.sqrt,
  cbrt: Math.cbrt,
  abs: Math.abs,
  floor: Math.floor,
  ceil: Math.ceil,
  round: Math.round,
  sign: Math.sign,
  min: Math.min,
  max: Math.max,
};

/**
 * Strips optional left-hand side like "f(x) = " or "y = " or "r(theta) = ".
 */
export function normalizeMathExpression(raw: string): string {
  const eqIndex = raw.indexOf('=');
  if (eqIndex !== -1) {
    return raw.slice(eqIndex + 1).trim();
  }
  return raw.trim();
}

function tokenize(expr: string): Token[] {
  const tokens: Token[] = [];
  let i = 0;
  while (i < expr.length) {
    const ch = expr[i];
    if (/\s/.test(ch)) {
      i++;
      continue;
    }
    if (/[0-9.]/.test(ch)) {
      let numStr = '';
      while (i < expr.length && /[0-9.]/.test(expr[i])) {
        numStr += expr[i++];
      }
      if (i < expr.length && (expr[i] === 'e' || expr[i] === 'E')) {
        const next = expr[i + 1];
        if (next && /[0-9+-]/.test(next)) {
          numStr += expr[i++];
          if (expr[i] === '+' || expr[i] === '-') {
            numStr += expr[i++];
          }
          while (i < expr.length && /[0-9]/.test(expr[i])) {
            numStr += expr[i++];
          }
        }
      }
      const val = Number(numStr);
      if (Number.isNaN(val)) {
        throw new Error(`Invalid number "${numStr}"`);
      }
      tokens.push({type: 'number', value: val});
      continue;
    }
    if (/[a-zA-Z_θπ]/.test(ch)) {
      let ident = '';
      while (i < expr.length && /[a-zA-Z0-9_θπ]/.test(expr[i])) {
        ident += expr[i++];
      }
      if (ident === 'π') ident = 'pi';
      if (ident === 'θ') ident = 'theta';
      tokens.push({type: 'ident', value: ident.toLowerCase()});
      continue;
    }
    if (ch === '(') {
      tokens.push({type: 'lparen'});
      i++;
      continue;
    }
    if (ch === ')') {
      tokens.push({type: 'rparen'});
      i++;
      continue;
    }
    if (ch === ',') {
      tokens.push({type: 'comma'});
      i++;
      continue;
    }
    if ('+-*/^'.includes(ch)) {
      tokens.push({type: 'op', value: ch});
      i++;
      continue;
    }
    throw new Error(`Unexpected character "${ch}"`);
  }

  // Insert implicit multiplication tokens (e.g. 2x, 3(x+1), xsin(x), )( )
  const withImplicit: Token[] = [];
  for (let idx = 0; idx < tokens.length; idx++) {
    const curr = tokens[idx];
    const prev = withImplicit[withImplicit.length - 1];
    if (prev) {
      const prevIsValue =
        prev.type === 'number' ||
        prev.type === 'rparen' ||
        (prev.type === 'ident' && !(prev.value in FUNCTIONS));
      const currStartsValue =
        curr.type === 'number' ||
        curr.type === 'lparen' ||
        curr.type === 'ident';
      if (prevIsValue && currStartsValue) {
        withImplicit.push({type: 'op', value: '*'});
      }
    }
    withImplicit.push(curr);
  }
  return withImplicit;
}

export type CompiledMathFn = (vars: Record<string, number>) => number;

export function compileMathExpression(rawExpression: string): CompiledMathFn {
  const cleaned = normalizeMathExpression(rawExpression);
  if (!cleaned) {
    throw new Error('Expression is empty');
  }
  const tokens = tokenize(cleaned);
  let pos = 0;

  function peek(): Token | undefined {
    return tokens[pos];
  }
  function consume(): Token {
    return tokens[pos++];
  }

  // Grammar:
  // Expr -> Term (('+' | '-') Term)*
  // Term -> Unary (('*' | '/') Unary)*
  // Unary -> ('+' | '-') Unary | Power
  // Power -> Primary ('^' Unary)?
  // Primary -> Number | Ident ('(' ArgList ')')? | '(' Expr ')'

  function parseExpr(): CompiledMathFn {
    let left = parseTerm();
    while (peek()?.type === 'op' && (peek() as {type: 'op'; value: string}).value.match(/[+-]/)) {
      const op = (consume() as {type: 'op'; value: string}).value;
      const right = parseTerm();
      const prevLeft = left;
      left =
        op === '+'
          ? (vars) => prevLeft(vars) + right(vars)
          : (vars) => prevLeft(vars) - right(vars);
    }
    return left;
  }

  function parseTerm(): CompiledMathFn {
    let left = parseUnary();
    while (peek()?.type === 'op' && (peek() as {type: 'op'; value: string}).value.match(/[*/]/)) {
      const op = (consume() as {type: 'op'; value: string}).value;
      const right = parseUnary();
      const prevLeft = left;
      left =
        op === '*'
          ? (vars) => prevLeft(vars) * right(vars)
          : (vars) => prevLeft(vars) / right(vars);
    }
    return left;
  }

  function parseUnary(): CompiledMathFn {
    const t = peek();
    if (t?.type === 'op' && (t.value === '+' || t.value === '-')) {
      consume();
      const inner = parseUnary();
      return t.value === '-' ? (vars) => -inner(vars) : inner;
    }
    return parsePower();
  }

  function parsePower(): CompiledMathFn {
    const base = parsePrimary();
    const t = peek();
    if (t?.type === 'op' && t.value === '^') {
      consume();
      const exp = parseUnary();
      return (vars) => Math.pow(base(vars), exp(vars));
    }
    return base;
  }

  function parsePrimary(): CompiledMathFn {
    const t = peek();
    if (!t) {
      throw new Error('Unexpected end of expression');
    }
    if (t.type === 'number') {
      consume();
      return () => t.value;
    }
    if (t.type === 'lparen') {
      consume();
      const inner = parseExpr();
      if (peek()?.type !== 'rparen') {
        throw new Error('Missing closing parenthesis');
      }
      consume();
      return inner;
    }
    if (t.type === 'ident') {
      consume();
      if (peek()?.type === 'lparen') {
        const fn = FUNCTIONS[t.value];
        if (!fn) {
          throw new Error(`Unknown function "${t.value}"`);
        }
        consume(); // '('
        const args: CompiledMathFn[] = [];
        if (peek()?.type !== 'rparen') {
          args.push(parseExpr());
          while (peek()?.type === 'comma') {
            consume();
            args.push(parseExpr());
          }
        }
        if (peek()?.type !== 'rparen') {
          throw new Error(`Missing ')' after arguments to ${t.value}`);
        }
        consume();
        return (vars) => fn(...args.map((a) => a(vars)));
      }
      if (t.value in CONSTANTS) {
        const c = CONSTANTS[t.value];
        return () => c;
      }
      return (vars) => {
        if (t.value in vars) return vars[t.value];
        throw new Error(`Unknown variable "${t.value}"`);
      };
    }
    throw new Error(`Unexpected token in expression`);
  }

  const fn = parseExpr();
  if (pos < tokens.length) {
    throw new Error('Unexpected trailing tokens');
  }
  return fn;
}

export function numericalDerivative(
  fn: CompiledMathFn,
  x: number,
  h = 1e-5
): number {
  const y1 = fn({x: x - h});
  const y2 = fn({x: x + h});
  return (y2 - y1) / (2 * h);
}

export interface SampledPoint {
  x: number;
  y: number;
}

export function sampleCartesianFunction(
  expression: string,
  xMin: number,
  xMax: number,
  samples = 360
): Array<SampledPoint | null> {
  const fn = compileMathExpression(expression);
  const out: Array<SampledPoint | null> = [];
  const step = (xMax - xMin) / samples;
  for (let i = 0; i <= samples; i++) {
    const x = xMin + i * step;
    const y = fn({x});
    if (!Number.isFinite(y) || Math.abs(y) > 1e6) {
      out.push(null);
    } else {
      out.push({x, y});
    }
  }
  return out;
}

export function samplePolarFunction(
  expression: string,
  tMin: number,
  tMax: number,
  samples = 420
): Array<SampledPoint | null> {
  const fn = compileMathExpression(expression);
  const out: Array<SampledPoint | null> = [];
  const step = (tMax - tMin) / samples;
  for (let i = 0; i <= samples; i++) {
    const theta = tMin + i * step;
    const r = fn({theta, t: theta, x: theta});
    if (!Number.isFinite(r) || Math.abs(r) > 1e6) {
      out.push(null);
    } else {
      out.push({x: r * Math.cos(theta), y: r * Math.sin(theta)});
    }
  }
  return out;
}

export function sampleParametricFunction(
  exprX: string,
  exprY: string,
  tMin: number,
  tMax: number,
  samples = 420
): Array<SampledPoint | null> {
  const fx = compileMathExpression(exprX);
  const fy = compileMathExpression(exprY);
  const out: Array<SampledPoint | null> = [];
  const step = (tMax - tMin) / samples;
  for (let i = 0; i <= samples; i++) {
    const t = tMin + i * step;
    const x = fx({t, theta: t});
    const y = fy({t, theta: t});
    if (!Number.isFinite(x) || !Number.isFinite(y) || Math.abs(x) > 1e6 || Math.abs(y) > 1e6) {
      out.push(null);
    } else {
      out.push({x, y});
    }
  }
  return out;
}
