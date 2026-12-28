use std::f64::consts::{E, PI};

#[derive(Debug, Clone, PartialEq)]
enum Token {
    Number(f64),
    Ident(String),
    Plus,
    Minus,
    Star,
    Slash,
    Caret,
    LParen,
    RParen,
}

fn tokenize(expr: &str) -> Result<Vec<Token>, String> {
    // Strip optional left-hand side such as "f(x) =" or "r(theta) ="
    let rhs = if let Some((_, right)) = expr.split_once('=') {
        right.trim()
    } else {
        expr.trim()
    };

    let mut raw = Vec::new();
    let chars: Vec<char> = rhs.chars().collect();
    let mut i = 0;
    while i < chars.len() {
        let ch = chars[i];
        if ch.is_whitespace() {
            i += 1;
            continue;
        }
        if ch.is_ascii_digit() || ch == '.' {
            let start = i;
            while i < chars.len() && (chars[i].is_ascii_digit() || chars[i] == '.') {
                i += 1;
            }
            let num: f64 = chars[start..i]
                .iter()
                .collect::<String>()
                .parse()
                .map_err(|_| "Invalid number literal".to_string())?;
            raw.push(Token::Number(num));
            continue;
        }
        if ch.is_ascii_alphabetic() || ch == '_' {
            let start = i;
            while i < chars.len() && (chars[i].is_ascii_alphanumeric() || chars[i] == '_') {
                i += 1;
            }
            let ident: String = chars[start..i].iter().collect();
            raw.push(Token::Ident(ident));
            continue;
        }
        let tok = match ch {
            '+' => Token::Plus,
            '-' => Token::Minus,
            '*' => Token::Star,
            '/' => Token::Slash,
            '^' => Token::Caret,
            '(' => Token::LParen,
            ')' => Token::RParen,
            _ => return Err(format!("Unsupported character '{ch}'")),
        };
        raw.push(tok);
        i += 1;
    }

    // Insert implicit multiplication: 2x, 2(x), (x)(y), x sin(x)
    let mut out = Vec::with_capacity(raw.len() * 2);
    for idx in 0..raw.len() {
        if idx > 0 {
            let prev = &raw[idx - 1];
            let curr = &raw[idx];
            let prev_val = matches!(prev, Token::Number(_) | Token::RParen)
                || matches!(prev, Token::Ident(name) if !is_builtin_fn(name));
            let curr_start = matches!(curr, Token::Number(_) | Token::Ident(_) | Token::LParen);
            if prev_val && curr_start {
                out.push(Token::Star);
            }
        }
        out.push(raw[idx].clone());
    }
    Ok(out)
}

fn is_builtin_fn(name: &str) -> bool {
    matches!(
        name,
        "sin" | "cos" | "tan" | "asin" | "acos" | "atan" | "sinh" | "cosh" | "tanh"
            | "exp" | "ln" | "log" | "log10" | "sqrt" | "abs"
    )
}

struct Parser<'a> {
    tokens: &'a [Token],
    pos: usize,
    var_name: &'a str,
    var_value: f64,
}

impl<'a> Parser<'a> {
    fn peek(&self) -> Option<&Token> {
        self.tokens.get(self.pos)
    }

    fn parse_expr(&mut self) -> Result<f64, String> {
        let mut lhs = self.parse_term()?;
        while let Some(tok) = self.peek() {
            match tok {
                Token::Plus => {
                    self.pos += 1;
                    lhs += self.parse_term()?;
                }
                Token::Minus => {
                    self.pos += 1;
                    lhs -= self.parse_term()?;
                }
                _ => break,
            }
        }
        Ok(lhs)
    }

    fn parse_term(&mut self) -> Result<f64, String> {
        let mut lhs = self.parse_power()?;
        while let Some(tok) = self.peek() {
            match tok {
                Token::Star => {
                    self.pos += 1;
                    lhs *= self.parse_power()?;
                }
                Token::Slash => {
                    self.pos += 1;
                    lhs /= self.parse_power()?;
                }
                _ => break,
            }
        }
        Ok(lhs)
    }

    fn parse_power(&mut self) -> Result<f64, String> {
        let base = self.parse_unary()?;
        if matches!(self.peek(), Some(Token::Caret)) {
            self.pos += 1;
            let exp = self.parse_power()?;
            Ok(base.powf(exp))
        } else {
            Ok(base)
        }
    }

    fn parse_unary(&mut self) -> Result<f64, String> {
        match self.peek() {
            Some(Token::Minus) => {
                self.pos += 1;
                Ok(-self.parse_unary()?)
            }
            Some(Token::Plus) => {
                self.pos += 1;
                self.parse_unary()
            }
            _ => self.parse_primary(),
        }
    }

    fn parse_primary(&mut self) -> Result<f64, String> {
        let tok = self
            .peek()
            .cloned()
            .ok_or_else(|| "Unexpected end of expression".to_string())?;
        self.pos += 1;
        match tok {
            Token::Number(n) => Ok(n),
            Token::LParen => {
                let val = self.parse_expr()?;
                if !matches!(self.peek(), Some(Token::RParen)) {
                    return Err("Missing closing parenthesis".to_string());
                }
                self.pos += 1;
                Ok(val)
            }
            Token::Ident(name) => {
                if matches!(self.peek(), Some(Token::LParen)) {
                    self.pos += 1;
                    let arg = self.parse_expr()?;
                    if !matches!(self.peek(), Some(Token::RParen)) {
                        return Err("Missing closing parenthesis".to_string());
                    }
                    self.pos += 1;
                    eval_builtin(&name, arg)
                } else if name == self.var_name || name == "x" || name == "theta" || name == "t" {
                    Ok(self.var_value)
                } else if name.eq_ignore_ascii_case("pi") {
                    Ok(PI)
                } else if name == "e" {
                    Ok(E)
                } else {
                    Err(format!("Unknown identifier '{name}'"))
                }
            }
            _ => Err("Unexpected token in expression".to_string()),
        }
    }
}

fn eval_builtin(name: &str, v: f64) -> Result<f64, String> {
    Ok(match name {
        "sin" => v.sin(),
        "cos" => v.cos(),
        "tan" => v.tan(),
        "asin" => v.asin(),
        "acos" => v.acos(),
        "atan" => v.atan(),
        "sinh" => v.sinh(),
        "cosh" => v.cosh(),
        "tanh" => v.tanh(),
        "exp" => v.exp(),
        "ln" | "log" => v.ln(),
        "log10" => v.log10(),
        "sqrt" => v.sqrt(),
        "abs" => v.abs(),
        _ => return Err(format!("Unknown function '{name}'")),
    })
}

pub fn eval_math_expression(expr: &str, var_name: &str, value: f64) -> Result<f64, String> {
    let tokens = tokenize(expr)?;
    let mut parser = Parser {
        tokens: &tokens,
        pos: 0,
        var_name,
        var_value: value,
    };
    let result = parser.parse_expr()?;
    if parser.pos < tokens.len() {
        return Err("Unexpected trailing tokens".to_string());
    }
    Ok(result)
}

pub fn sample_cartesian(expr: &str, x_min: f64, x_max: f64, samples: usize) -> Result<Vec<(f64, f64)>, String> {
    let tokens = tokenize(expr)?;
    let n = samples.max(2);
    let step = (x_max - x_min) / (n as f64);
    let mut pts = Vec::with_capacity(n + 1);
    for i in 0..=n {
        let x = x_min + step * (i as f64);
        let mut p = Parser {
            tokens: &tokens,
            pos: 0,
            var_name: "x",
            var_value: x,
        };
        let y = p.parse_expr().unwrap_or(f64::NAN);
        pts.push((x, y));
    }
    Ok(pts)
}

pub fn sample_polar(expr: &str, t_min: f64, t_max: f64, samples: usize) -> Result<Vec<(f64, f64)>, String> {
    let tokens = tokenize(expr)?;
    let n = samples.max(2);
    let step = (t_max - t_min) / (n as f64);
    let mut pts = Vec::with_capacity(n + 1);
    for i in 0..=n {
        let theta = t_min + step * (i as f64);
        let mut p = Parser {
            tokens: &tokens,
            pos: 0,
            var_name: "theta",
            var_value: theta,
        };
        let r = p.parse_expr().unwrap_or(f64::NAN);
        if r.is_finite() {
            pts.push((r * theta.cos(), r * theta.sin()));
        } else {
            pts.push((f64::NAN, f64::NAN));
        }
    }
    Ok(pts)
}
