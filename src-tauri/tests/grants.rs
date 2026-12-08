// Runs the tests inside src/grants.rs. They cannot run as library unit tests:
// on Windows a test program that links the whole app fails to start.
#[path = "../src/grants.rs"]
mod grants;
