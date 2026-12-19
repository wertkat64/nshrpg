use crate::rules::constants::{
    HALF_POINT_MULTIPLIER, MAX_FORMULA_DEPTH, MAX_FORMULA_LENGTH, MIN_STAT_HALF,
    STAT_FORMULA_MULTIPLIER,
};
use crate::rules::half_points::{is_valid_stat_value, to_half_points};
use crate::rules::types::{FormulaErrorCode, FormulaEvaluationResult, StatKey, StatsMap};

#[derive(Debug, Clone)]
enum Token {
    Number(f64),
    Stat(StatKey),
    Op(char),
    LParen,
    RParen,
    Eof,
}

#[derive(Debug)]
struct ParseError {
    code: FormulaErrorCode,
    token: Option<String>,
}

impl ParseError {
    fn new(code: FormulaErrorCode) -> Self {
        Self { code, token: None }
    }

    fn with_token(code: FormulaErrorCode, token: impl Into<String>) -> Self {
        Self {
            code,
            token: Some(token.into()),
        }
    }
}

const HALF_POINT_FORMULA_FACTOR: f64 = STAT_FORMULA_MULTIPLIER / (HALF_POINT_MULTIPLIER as f64);

fn is_valid_number_str(raw: &str) -> bool {
    let mut dots = 0;
    let mut digits = 0;
    for ch in raw.chars() {
        if ch.is_ascii_digit() {
            digits += 1;
        } else if ch == '.' || ch == ',' {
            dots += 1;
            if dots > 1 {
                return false;
            }
        } else {
            return false;
        }
    }
    if digits == 0 {
        return false;
    }
    // Reject trailing separator like "1."
    !raw.ends_with('.') && !raw.ends_with(',')
}

fn tokenize(input: &str) -> Result<Vec<Token>, ParseError> {
    let chars: Vec<char> = input.chars().collect();
    let mut tokens = Vec::new();
    let mut i = 0;

    while i < chars.len() {
        let ch = chars[i];
        if ch.is_whitespace() {
            i += 1;
            continue;
        }
        if matches!(ch, '+' | '-' | '*' | '/') {
            tokens.push(Token::Op(ch));
            i += 1;
            continue;
        }
        if ch == '(' {
            tokens.push(Token::LParen);
            i += 1;
            continue;
        }
        if ch == ')' {
            tokens.push(Token::RParen);
            i += 1;
            continue;
        }
        if ch.is_ascii_digit() || ch == '.' || ch == ',' {
            let start = i;
            while i < chars.len() && (chars[i].is_ascii_digit() || chars[i] == '.' || chars[i] == ',')
            {
                i += 1;
            }
            let raw: String = chars[start..i].iter().collect();
            if !is_valid_number_str(&raw) {
                return Err(ParseError::with_token(FormulaErrorCode::InvalidNumber, raw));
            }
            let normalized = raw.replace(',', ".");
            let value: f64 = normalized
                .parse()
                .map_err(|_| ParseError::with_token(FormulaErrorCode::InvalidNumber, raw.clone()))?;
            if !value.is_finite() {
                return Err(ParseError::with_token(FormulaErrorCode::InvalidNumber, raw));
            }
            tokens.push(Token::Number(value));
            continue;
        }
        if ch.is_ascii_alphabetic() || ch == '_' {
            let start = i;
            while i < chars.len() && (chars[i].is_ascii_alphanumeric() || chars[i] == '_') {
                i += 1;
            }
            let ident: String = chars[start..i].iter().collect::<String>().to_uppercase();
            let key = StatKey::from_str_upper(&ident)
                .ok_or_else(|| ParseError::with_token(FormulaErrorCode::UnknownStat, ident))?;
            tokens.push(Token::Stat(key));
            continue;
        }
        return Err(ParseError::with_token(
            FormulaErrorCode::InvalidCharacter,
            ch.to_string(),
        ));
    }

    tokens.push(Token::Eof);
    Ok(tokens)
}

struct FormulaParser<'a> {
    tokens: &'a [Token],
    stats: StatsMap,
    index: usize,
}

impl<'a> FormulaParser<'a> {
    fn new(tokens: &'a [Token], stats: StatsMap) -> Self {
        Self {
            tokens,
            stats,
            index: 0,
        }
    }

    fn peek(&self) -> &Token {
        self.tokens.get(self.index).unwrap_or(&Token::Eof)
    }

    fn advance(&mut self) -> Token {
        let tok = self.peek().clone();
        if self.index + 1 < self.tokens.len() {
            self.index += 1;
        }
        tok
    }

    fn parse(&mut self) -> Result<f64, ParseError> {
        let result = self.parse_expr(0)?;
        match self.peek() {
            Token::RParen => Err(ParseError::new(FormulaErrorCode::UnmatchedParen)),
            Token::Eof => Ok(result),
            _ => Err(ParseError::new(FormulaErrorCode::SyntaxError)),
        }
    }

    fn parse_expr(&mut self, depth: usize) -> Result<f64, ParseError> {
        let mut left = self.parse_term(depth)?;
        loop {
            match self.peek() {
                Token::Op('+') => {
                    self.advance();
                    let right = self.parse_term(depth)?;
                    left += right;
                }
                Token::Op('-') => {
                    self.advance();
                    let right = self.parse_term(depth)?;
                    left -= right;
                }
                _ => break,
            }
            if !left.is_finite() {
                return Err(ParseError::new(FormulaErrorCode::NonFiniteResult));
            }
        }
        Ok(left)
    }

    fn parse_term(&mut self, depth: usize) -> Result<f64, ParseError> {
        let mut left = self.parse_unary(depth)?;
        loop {
            match self.peek() {
                Token::Op('*') => {
                    self.advance();
                    let right = self.parse_unary(depth)?;
                    left *= right;
                }
                Token::Op('/') => {
                    self.advance();
                    let right = self.parse_unary(depth)?;
                    if right == 0.0 {
                        return Err(ParseError::new(FormulaErrorCode::DivisionByZero));
                    }
                    left /= right;
                }
                _ => break,
            }
            if !left.is_finite() {
                return Err(ParseError::new(FormulaErrorCode::NonFiniteResult));
            }
        }
        Ok(left)
    }

    fn parse_unary(&mut self, depth: usize) -> Result<f64, ParseError> {
        let mut sign = 1.0;
        loop {
            match self.peek() {
                Token::Op('+') => {
                    self.advance();
                }
                Token::Op('-') => {
                    self.advance();
                    sign = -sign;
                }
                _ => break,
            }
        }
        let val = sign * self.parse_primary(depth)?;
        if !val.is_finite() {
            return Err(ParseError::new(FormulaErrorCode::NonFiniteResult));
        }
        Ok(val)
    }

    fn parse_primary(&mut self, depth: usize) -> Result<f64, ParseError> {
        match self.peek().clone() {
            Token::Number(n) => {
                self.advance();
                Ok(n)
            }
            Token::Stat(key) => {
                self.advance();
                let raw_stat = self.stats.get(key);
                let half = if is_valid_stat_value(raw_stat) {
                    to_half_points(raw_stat)
                } else {
                    MIN_STAT_HALF
                };
                Ok((half as f64) * HALF_POINT_FORMULA_FACTOR)
            }
            Token::LParen => {
                let next_depth = depth + 1;
                if next_depth > MAX_FORMULA_DEPTH {
                    return Err(ParseError::new(FormulaErrorCode::MaxDepthExceeded));
                }
                self.advance();
                if matches!(self.peek(), Token::RParen) {
                    return Err(ParseError::new(FormulaErrorCode::SyntaxError));
                }
                let inner = self.parse_expr(next_depth)?;
                if !matches!(self.peek(), Token::RParen) {
                    return Err(ParseError::new(FormulaErrorCode::UnmatchedParen));
                }
                self.advance();
                Ok(inner)
            }
            _ => Err(ParseError::new(FormulaErrorCode::SyntaxError)),
        }
    }
}

fn normalize_computed_value(raw: f64) -> f64 {
    let rounded = ((raw + f64::EPSILON) * 100.0).round() / 100.0;
    if rounded == 0.0 {
        0.0
    } else {
        rounded
    }
}

/// Formats a finite numeric formula output to at most 2 decimals without trailing zeroes.
pub fn format_formula_value(value: f64) -> String {
    let normalized = normalize_computed_value(value);
    if normalized.fract() == 0.0 {
        format!("{}", normalized as i64)
    } else {
        let s = format!("{normalized:.2}");
        s.trim_end_matches('0').trim_end_matches('.').to_string()
    }
}

/// Safely parses and evaluates an NSHRPG technique formula using STAT x 100 scale.
pub fn evaluate_technique_formula(formula: &str, stats: StatsMap) -> FormulaEvaluationResult {
    if formula.trim().is_empty() {
        return FormulaEvaluationResult::Empty;
    }

    if formula.chars().count() > MAX_FORMULA_LENGTH {
        return FormulaEvaluationResult::Error {
            error_code: FormulaErrorCode::FormulaTooLong,
            token: None,
        };
    }

    let tokens = match tokenize(formula) {
        Ok(t) => t,
        Err(err) => {
            return FormulaEvaluationResult::Error {
                error_code: err.code,
                token: err.token,
            };
        }
    };

    let mut parser = FormulaParser::new(&tokens, stats);
    match parser.parse() {
        Ok(raw_result) => {
            let value = normalize_computed_value(raw_result);
            if !value.is_finite() {
                return FormulaEvaluationResult::Error {
                    error_code: FormulaErrorCode::NonFiniteResult,
                    token: None,
                };
            }
            FormulaEvaluationResult::Ok {
                value,
                formatted_value: format_formula_value(value),
            }
        }
        Err(err) => FormulaEvaluationResult::Error {
            error_code: err.code,
            token: err.token,
        },
    }
}
