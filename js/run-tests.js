var runTests = require('./logic.test.js').runTests;
var results = runTests();
var failed = 0;
for (var i = 0; i < results.length; i += 1) {
  var result = results[i];
  if (result.ok) console.log('PASS  ' + result.name);
  else {
    failed += 1;
    console.log('FAIL  ' + result.name);
    console.log('      ' + result.error);
  }
}
console.log((results.length - failed) + '/' + results.length + ' passed');
if (failed) process.exit(1);
