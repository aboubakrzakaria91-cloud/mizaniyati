// SHA-256 of the one-time code that sets up the app the first time (it works only while no PIN exists yet).
// The code itself is never in the repo: it sits in SETUP-CODE.txt on the computer it was made on (git-ignored).
// A hash of a 99-bit random code reveals nothing useful.
export const SETUP_CODE_HASH = '0de80702305ba4ea673723806233b0316a40ce53e9362445c93acf14416252e1';
