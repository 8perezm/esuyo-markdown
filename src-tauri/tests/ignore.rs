// Runs the tests inside `src/ignore.rs` as a program of their own, like `grants.rs`.
// The module's entry points go unused here, hence the allow.
#[path = "../src/ignore.rs"]
#[allow(dead_code)]
mod ignore;
