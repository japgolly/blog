---
title: Testing Webapps
pubDatetime: 2026-12-09T15:30:00+11:00
tags:
  - fp
  - integration-testing
  - playwright
  - programming
  - scala
  - selenium
  - test-state
  - testing
description: A practical guide to webapp testing with Scala Test State and DOM zippers, and how it compares to Selenium, Playwright, and Cypress.
---

In [the previous article](/blog/posts/2026/testing-moving-targets/) we discussed
why stateful integration testing deserves its own paradigm, what an ideal API looks like,
and how [Scala Test State](https://github.com/japgolly/test-state) puts it into practice.
If you haven't read it I suggest you do so first.

In this article we'll look at testing webapps specifically,
and discuss the advantages of using [Test State](https://github.com/japgolly/test-state) over raw
[Selenium](https://www.selenium.dev/), [Playwright](https://playwright.dev/), and [Cypress](https://www.cypress.io/).

## Zippers

### What is a zipper?

A zipper is an immutable data structure that focuses on a single value amongst a range of values.
It provides you methods to move around and change the focus.

For example, you could have a zipper over a non-empty list that focuses on a single element
(meaning you can call a method like `.focus` or `.extract` to retrieve the focused element),
and provides methods for moving left or right.

Here's an example of a zipper over `Vector` in Scala:

```scala
class VectorZipper[A](vec: Vector[A], idx: Int) {
  assert(vec.indices.contains(idx))

  def focus: A =
    vec(idx)

  def left: Option[VectorZipper[A]] =
    Option.when(idx > 0)(new VectorZipper(vec, idx - 1))

  def right: Option[VectorZipper[A]] =
    Option.when(idx < vec.length - 1)(new VectorZipper(vec, idx + 1))
}
```

> [!INFO]
> FP geek out: Zippers are comonads (the dual/inverse of monads) meaning they support these functions:
>
> ```scala
> trait Zipper[A] {
>   def extract: A                              // counit
>   def map[B](f: A => B): Zipper[B]            // comap (which is just map)
>   def extend[B](f: Zipper[A] => B): Zipper[B] // coflatMap / cobind
>   def duplicate: Zipper[Zipper[A]]            // coflatten / cojoin
> }
> ```

### DOM Zipper

Test State contains the concept of a DOM zipper:
an immutable data type that focuses on a specific element of a webpage.

Rather than writing code like this raw Selenium:

```scala
val driver: WebDriver

val emailField =
  driver.findElement(By.cssSelector("main .sidebar form.login input[name=email]"))

val passwordField =
  driver.findElement(By.cssSelector("main .sidebar form.login input[name=password]"))

val loginButton =
  driver.findElements(By.cssSelector("main .sidebar form.login button"))
    .get(1) // take the second button
```

You instead write code like this:

```scala
val root: DomZipperSelenium

val loginForm     = root("main .sidebar form.login")
val emailField    = loginForm("input[name=email]")
val passwordField = loginForm("input[name=password]")
val loginButton   = loginForm("button", 2 of 2)
```

Each line above will fail if there isn't exactly one matching element.
How failure is handled is configurable, but the default is to throw an exception,
failing and retrying the entire observation.
_(The other two built-in means of handling failure are to return an `Option[Result]` or an `Either[String, Result]`, plus you can also provide your own handler.)_

The `loginForm("button", 2 of 2)` fails if there aren't exactly 2 buttons to choose from.
This helps you fail fast if your inspection logic needs an update, rather than the test silently proceeding
with the wrong elements.
For example, if a third button was added and the login button changed from the second to the third,
rather than the tests saying they successfully clicked Login, you'd get an error message like this:

```txt test-state-report
✘ Observation
    DomZipperException: Query failed: [button]. Expected 2 results, not 3.
    DESC: html -> main .sidebar form.login
    HTML: <form>
     <input type=text name=email value="">
     <input type=password name=password value="">
     <button>Forgot my password</button>
     <button>Reset</button>
     <button>Login</button>
    </form>
```

Notice that the output is scoped to the HTML of `loginForm` rather than showing you the whole page.

You might want to make your test more robust by checking the button text rather than position.
Such code would look like this:

```scala
val loginButton = loginForm("button", _.innerText == "Login")
```

For demonstrative purposes, you could also accomplish the same using the DomCollection API, as follows:

```scala
val loginButton =
  loginForm.collect1n("button")     // Returns a DomCollection of 1 or more buttons
    .filter(_.innerText == "Login") // Filter by button text
    .singleton                      // Expect a single result and throw otherwise
```

Documentation on the DOM zipper API can be found
[here](https://github.com/japgolly/test-state/blob/main/doc/DOM_ZIPPERS.md).

### Implementations

Test State comes with a number of DOM zipper implementations:

- a JS implementation for use from Scala.js
- a JVM implementation using [Jsoup](https://jsoup.org) for static, in-memory HTML
- a JVM implementation using [Playwright](https://playwright.dev/java/)
- a JVM implementation using [Selenium](https://www.selenium.dev/)

When I'm working on Scala.js projects, rather than spin up a real browser,
I tend to test in Node with [JSDOM](https://jsdom.org/) using
[scala-js-env-jsdom-nodejs](https://github.com/scala-js/scala-js-env-jsdom-nodejs).
This keeps the tests fast and lightweight and allows me to write Test State as unit tests that get run as a normal
part of `sbt test`.
_(A demo can be found [here](https://github.com/japgolly/test-state/tree/main/examples/js), or if you're really ambitious, there are tons of examples of a Big Serious real-world app being tested with it [here in ShipReq](https://github.com/shipreq/shipreq/tree/main/Code/webapp-client-project/src/test/scala/shipreq/webapp/client/project/app/pages).)_

When choosing a DOM zipper implementation, most of the code and concepts stay the same. The differences are:

1. you use a different ref (eg. a JSDOM element instead of a Selenium `WebDriver`)
1. you use a different zipper (eg. `DomZipperJs` instead of `DomZipperSelenium`)
1. the DOM type is different (eg. a JSDOM element instead of a Selenium `WebElement`)

## Selenium or Playwright?

This blog post is about testing a live webapp externally so our choices of DOM zipper and web driver/automation
are either Selenium or Playwright.

### Performance

It's common knowledge that Selenium is kind of slow.
As such there are two DOM zippers available for Selenium:

1. `DomZipperSelenium` - Uses straightforward Selenium (slow).
1. `FastDomZipperSelenium` - Uses `DomZippersFastAndSlow` which fuses two DOM zippers together and uses the fast
   zipper for _inspection_, and the slow zipper for _interaction_. `FastDomZipperSelenium` uses Selenium on the slow path
   and [Jsoup](https://jsoup.org/) on the fast path, meaning that inspection occurs in-memory rather than the
   Selenium `WebDriver` making HTTP calls.
   This has resulted in speedups of 5-50x in real-world examples.
   The zipper API is the same so it's a drop-in replacement.

For Playwright there's only one DOM zipper available: `DomZipperPlaywright`.
You _could_ use `DomZippersFastAndSlow` yourself to pair it up with Jsoup if you wanted to,
but Playwright's fast enough and smart enough that it's not necessary.

Let's compare Selenium and Playwright for performance.
We'll use `FastDomZipperSelenium` as our Selenium zipper.

Interestingly, for the short examples on GitHub, Selenium is faster in terms of wall time.
Selenium starts up faster but the test takes longer, whereas Playwright starts up slower but the test is faster.

```txt test-state-report file=selenium.report.txt
✓ Initial state.
✓ Add item: 'hello'
✓ Add item: 'hello2'
✓ Add item: ' blah 3 '
✓ Complete item: hello2
✓ Toggle ShowCompleted
✓ Toggle ShowCompleted
✓ Complete item: blah 3
✓ All pass.
// [!code highlight:2]
Performed 10 actions, 97 checks (with 3 retries) in 2.5 sec.
+ teststate.example.selenium.todo.SeleniumTodoTest 4845ms
```

```txt test-state-report file=playwright.report.txt
✓ Initial state.
✓ Add item: 'hello'
✓ Add item: 'hello2'
✓ Add item: ' blah 3 '
✓ Complete item: hello2
✓ Toggle ShowCompleted
✓ Toggle ShowCompleted
✓ Complete item: blah 3
✓ All pass.
// [!code highlight:2]
Performed 10 actions, 97 checks in 1.0 sec.
+ teststate.example.playwright.PlaywrightTodoTest 5777ms
```

What about on a larger test? I benchmarked a test with 100 steps of 5 actions per step, and these were the results:

```txt test-state-report file=selenium.report.txt
✓ Initial state.
✓ 100 steps
✓ All pass.
// [!code highlight:2]
Performed 500 actions, 3812 checks (with 3 retries) in 187.2 sec.
Selenium benchmark completed in 202.2 sec.
```

```txt test-state-report file=playwright.report.txt
✓ Initial state.
✓ 100 steps
✓ All pass.
// [!code highlight:2]
Performed 500 actions, 3812 checks in 44.4 sec.
Playwright benchmark completed in 49.9 sec.
```

That's about 400 ms/(action + obs) on average with Selenium + Jsoup, and about 100 ms/(action + obs) with Playwright.
Playwright is 4x faster!

### Parallelism

A great way to speed up a suite of Selenium tests is to run them all in parallel in the same browser.

Test State provides utilities for doing this.
See [the documentation here](https://github.com/japgolly/test-state/blob/main/doc/SELENIUM.md#running-tests-in-parallel)
and [example code here](https://github.com/japgolly/test-state/blob/main/examples/jvm/src/test/scala/teststate/example/selenium/todo_parallel/SeleniumParallelTest.scala).

The `MultiBrowser` and `Tab` utilities allocate a dedicated tab per test and coordinate switching tabs automatically
around each observation and action.
Because `FastDomZipperSelenium` runs assertions in-memory and retries happen asynchronously across tabs,
tests interleave smoothly and finish dramatically faster.

![Parallel Selenium tests running in the same browser](assets/selenium-parallel.gif)

Playwright isn't thread-safe and so if you want parallelism you need to supply your own mutex
so that it's only ever used from one thread at a time.
Because Playwright implicitly waits for elements to become available, even if you add your own locking,
other threads end up blocked waiting on the lock while Playwright waits, defeating the point.

Therefore it's recommended to use separate `Playwright` instances in parallel, rather than sharing the browser.
This makes it a bit more resource-heavy.

## Testing with Playwright

Let's use Playwright for our example.
It's faster than Selenium, plus it has better tracing/debugging tools available.

> [!INFO]
> A full Playwright example is
> [here](https://github.com/japgolly/test-state/tree/main/examples/jvm/src/test/scala/teststate/example/playwright)
> if you'd like to get your hands on something you can run yourself.

### Getting started

Firstly let's add the dependencies to our `sbt` build:

```scala
val TestStateVer = "3.3.0"

libraryDependencies ++= Seq(
  "com.github.japgolly.test-state" %% "core"                  % TestStateVer % Test,
  "com.github.japgolly.test-state" %% "dom-zipper-playwright" % TestStateVer % Test,
)
```

Next we'll create our own `TestState` object and mixin our choice of features.

```scala
object TestState
  extends teststate.Exports
    with teststate.domzipper.playwright.Exports
```

This is also a natural place to store testing utilities so
we'll go ahead and add a method that starts a new headless Chrome.

```scala
import com.microsoft.playwright._

object TestState
  extends teststate.Exports
    with teststate.domzipper.playwright.Exports {

  def newChrome(playwright: Playwright, url: String) = {
    val browser = playwright.chromium().launch()
    val page = browser.newPage()
    page.navigate(url)
    // timeout after 3s instead of the default 30s
    // keep in mind that we'll also have retries at the test-state level
    page.setDefaultTimeout(3000)
    page
  }
}
```

### Observations

We'll start with our obs.
<br>_(I like to use `$` as the zipper name because it's reminiscent of jQuery and I guess I'm a bit old like that.)_

```scala
class Obs($: DomZipperPlaywright) {

  private val loginForm = $("main .sidebar form.login")

  val emailField    = loginForm("input[name=email]")
  val emailValue    = emailField.value
  val passwordField = loginForm("input[name=password]")
  val passwordValue = passwordField.value
  val loginButton   = loginForm("button", _.innerText == "Login")
}
```

Okay so this will give us enough to login but what happens after login when the form disappears
and other content is shown? We create a class for each section and make it optional.

```scala
class Obs($: DomZipperPlaywright) {

  // Shown when not logged in
  val loginForm: Option[Obs.LoginForm] =
    $.collect01("main .sidebar form.login").map(new Obs.LoginForm(_))

  // Shown after login
  val accountInfo: Option[Obs.AccountInfo] =
    $.collect01("#account").map(new Obs.AccountInfo(_))
}

object Obs {
  class LoginForm($: DomZipperPlaywright) {
    val emailField    = $("input[name=email]")
    val emailValue    = emailField.value
    val passwordField = $("input[name=password]")
    val passwordValue = passwordField.value
    val loginButton   = $("button", _.innerText == "Login")
  }

  class AccountInfo($: DomZipperPlaywright) {
    val username = $(".username").innerText
  }
}
```

We could also have made `Obs` a sum type (i.e. a union).
I typically use sum types for different webapp pages (or different routes in an SPA)
and `Option`s for dynamic screen content.

Don't be afraid to modularise and DRY up your observations.
For example, we could create a `TextField` and use it in `LoginForm`:

```scala
object Obs {
  class TextField($: DomZipperPlaywright) {
    def set(value: String): Unit = $.dom.fill(value)
    val value: String            = $.value
    val enabled: Boolean         = $.enabled
  }

  class LoginForm($: DomZipperPlaywright) {
    val email       = new TextField($("input[name=email]"))
    val password    = new TextField($("input[name=password]"))
    val loginButton = $("button", _.innerText == "Login")
  }
  // ...
}
```

When we call `.dom` we get a Playwright `Locator` which we can call `.fill` on to
focus the input, clear any existing text, and set its value.

Also notice that we store `value` and `enabled` as fields.
This is because we want to take an immutable snapshot of the page's state —
we don't want to expose the zipper because that would facilitate dynamic lookups.

### Test DSL

Next we'll want to create a DSL for our tests.
This consists of _focuses_ and _actions_.

First we'll create a Test State DSL and lock in our types:

```scala
import com.microsoft.playwright.Page

object TestDsl {
            // [Ref, Obs, State]
  val dsl = Dsl[Page, Obs, Unit] // defaults to F[_] = Id, Error = String
}
```

> [!NOTE]
> We're using `Id` as our effect type because it makes observations so much easier,
> and it's the intended way of using Playwright (a Java library) and DOM zippers.
> We already get the benefits of FP via Test State itself, plus if we really want to,
> we can apply a transformation to something like `IO` at the end of our test construction,
> or wrap our entire observation in `IO`.

Next we start adding focuses for all the data that we want to be able to assert in our tests.

```scala
object TestDsl {
  val dsl = Dsl[Page, Obs, Unit]

  val loginFormVisible =
    dsl.focus("Login form is visible").value(_.obs.loginForm.isDefined)

  val accountInfoVisible =
    dsl.focus("Account info is visible").value(_.obs.accountInfo.isDefined)

  val loginEmailValue =
    dsl.focus("Login email").option(_.obs.loginForm.map(_.email.value))

  val loginPasswordValue =
    dsl.focus("Login password").option(_.obs.loginForm.map(_.password.value))

  val accountUsername =
    dsl.focus("Account username").option(_.obs.accountInfo.map(_.username))
}
```

Next we add actions:

```scala
object TestDsl {
  // ...

  def setLoginEmail(e: String) =
    dsl.action(s"Set login email: $e")(_.obs.loginForm.get.email.set(e))

  def setLoginPassword(p: String) =
    dsl.action(s"Set login password: $p")(_.obs.loginForm.get.password.set(p))

  val clickLoginButton =
    dsl.action("Click login button")(_.obs.loginForm.get.loginButton.dom.click())
}
```

You might object to me using `.get` because it can throw exceptions and you'd be right.
There are two ways of improving upon this.

1. Use `.attempt` and pattern match, returning an optional error message:

   ```scala
   def setLoginEmail(value: String) =
     dsl.action(s"Set login email: $value").attempt(_.obs.loginForm match {
       case Some(f) => f.email.set(value); None
       case None    => Some("Login form not visible.")
     })

   def setLoginPassword(value: String) =
     dsl.action(s"Set login password: $value").attempt(_.obs.loginForm match {
       case Some(f) => f.password.set(value); None
       case None    => Some("Login form not visible.")
     })

   val clickLoginButton =
     dsl.action("Click login button").attempt(_.obs.loginForm match {
       case Some(f) => f.loginButton.dom.click(); None
       case None    => Some("Login form not visible.")
     })
   ```

   Noisy and a bit verbose but if we wanted to, we could abstract away the common machinery by
   adding a<br>`loginFormAction(f: LoginForm => Unit): Option[String]` to our `Obs`.

   ```scala
   def setLoginEmail(value: String) =
     dsl.action(s"Set login email: $value").attempt(_.obs.loginFormAction(
       _.email.set(value)))

   def setLoginPassword(value: String) =
     dsl.action(s"Set login password: $value").attempt(_.obs.loginFormAction(
       _.password.set(value)))

   val clickLoginButton =
     dsl.action("Click login button").attempt(_.obs.loginFormAction(
       _.loginButton.dom.click()))
   ```

1. Use pre-conditions:

   ```scala
   def setLoginEmail(e: String) =
     loginFormVisible.assert.equal(true) +>
     dsl.action(s"Set login email: $e")(_.obs.loginForm.get.email.set(e))

   def setLoginPassword(p: String) =
     loginFormVisible.assert.equal(true) +>
     dsl.action(s"Set login password: $p")(_.obs.loginForm.get.password.set(p))

   val clickLoginButton =
     loginFormVisible.assert.equal(true) +>
     dsl.action("Click login button")(_.obs.loginForm.get.loginButton.dom.click())
   ```

   This will only run our actions if our pre-conditions are true, meaning that `.get` will never fail.

Speaking of conditions, we could also add post-conditions to our actions to make things safer:

```scala
def setLoginEmail(e: String) =
  loginFormVisible.assert.equal(true) +>
  dsl.action(s"Set login email: $e")(_.obs.loginForm.get.email.set(e)) +>
  loginEmailValue.assert.contains(e)

def setLoginPassword(p: String) =
  loginFormVisible.assert.equal(true) +>
  dsl.action(s"Set login password: $p")(_.obs.loginForm.get.password.set(p)) +>
  loginPasswordValue.assert.contains(p)
```

Another thing to notice is that we're exposing the `loginButton` zipper for our action to call `.dom.click()` on.
Exposing zippers is a bad practice because it facilitates inspecting live values from focuses,
rather than inspecting `val`s that the `Obs` captures as part of its snapshot.
There are two ways to mitigate this.

1. Move the `.dom` call into `Obs`:

   ```scala
   // In Obs:
   val loginButton = $("button", _.innerText == "Login").dom

   // In TestDsl:
   val clickLoginButton =
     dsl.action("Click login button")(_.obs.loginForm.get.loginButton.click())
   ```

2. Use `.prepare` to prepare a click function:

   ```scala
   // In Obs:
   val clickLoginButton: () => Unit =
     $("button", _.innerText == "Login").prepare(_.dom.click())

   // In TestDsl:
   val clickLoginButton =
     dsl.action("Click login button")(_.obs.loginForm.get.clickLoginButton())
   ```

Exposing the dom (i.e. a Playwright `Locator`) is better than exposing the zipper
but it still facilitates dynamic inspection.
Preparing a click function is a bit more verbose but it totally prevents live inspection.
It's up to you how safe/pedantic you want to be.

### Writing tests

Now we're ready to use our DSL to write tests.

```scala
val test = (
  // Set the login user
  setLoginEmail("testuser123@test.com")

  // Attempt login with wrong password
  >> setLoginPassword("wrong")
  >> clickLoginButton
  +> loginFormVisible.assert.equal(true)
  +> accountInfoVisible.assert.equal(false)

  // Attempt login with right password
  >> setLoginPassword("test_account_123_!")
  >> clickLoginButton
  +> loginFormVisible.assert.equal(false)
  +> accountUsername.assert.contains("testuser123")
)
```

Easy. It's all just using our test DSL and composition.
I like that it's something a human tester could read and comprehend.

### Invariants

Let's add an invariant that the login form and account info should never both be shown at the same time.
Here we'll call `.run` on our focuses to fetch the current value.

```scala
val invariant =
  dsl.test("Login form and account info are mutually exclusive.")(os =>
   !(loginFormVisible.run(os) && accountInfoVisible.run(os)))
```

_(`os` is short for "obs + state".)_

That's all there is to it. Short and sweet.

### Running tests

First we need an observer. It takes a `Ref` (which in our case is a Playwright `Page`) and returns an `Obs`.

```scala
val observer = dsl.observer { page =>
  val $ = DomZipperPlaywright.html(page)
  $.ensureConsistency(new Obs(_))
}
```

We're using `ensureConsistency` here to ensure that the state of the page doesn't change mid-observation.
If the page _does_ change during observation, then an error will be thrown and our retry policy will kick in.
This ensures the target site is stable, and if not, has enough time to stabilise.

To be able to run our tests we simply create a test plan,
then follow the API until we get to the `.run(): Report` method.
Once we've got a `Report` we'll simply call `.assert()` on it to log the results to the screen and throw an
assertion failure if the test failed.

```scala
val playwright = Playwright.create()
try {
  val page = newChrome(playwright, "https://test-url.com")
  Plan(test, invariant)
    .withoutState
    .withObserver(observer)
    .withRef(page)
    .withRetryPolicy(Retry.Policy.fixedIntervalWithTimeout(20 millis, 10 seconds))
    .run()
    .assert()
} finally
  playwright.close()
```

This yields a report like the following on success:

```txt test-state-report
✓ Initial state.
✓ Set login email: testuser123@test.com
✓ Set login password: wrong
✓ Click login button
✓ Set login password: test_account_123_!
✓ Click login button
✓ All pass.
Performed 5 actions, 18 checks in 612 ms.
```

And if we had a bug that rendered account info after login _without_ hiding the login form,
we could expect to see:

```txt test-state-report
✓ Initial state.
✓ Set login email: testuser123@test.com
✓ Set login password: wrong
✓ Click login button
✓ Set login password: test_account_123_!
✘ Click login button
  ✓ Pre-conditions
    ✓ Login form is visible should be true.
  ✓ Action
  ✘ Post-conditions
    ✘ Login form is visible should be false, got true.
    ✓ Account username should contain "testuser123".
  ✘ Invariants
    ✘ Login form and account info are mutually exclusive.
Performed 5 actions, 18 checks (with 42 retries) in 10.6 sec.
```

## Screenshots

If you'd like to take a screenshot at the end, you don't need anything from Test State,
you simply use Playwright as you normally would. For example, your code could look like this:

```scala
val playwright = Playwright.create()
try {
  val page = newChrome(playwright, "https://test-url.com")

  val report = Plan(test, invariant)
    .withoutState
    .withObserver(observer)
    .withRef(page)
    .withRetryPolicy(Retry.Policy.fixedIntervalWithTimeout(20 millis, 10 seconds))
    .run()

  // [!code highlight:6]
  // Take a screenshot on failure
  if (report.failed) {
    val path = Paths.get("screenshot.png")
    page.screenshot(new Page.ScreenshotOptions().setPath(path))
    System.err.println(s"Screenshot saved to: $path")
  }

  report.assert()
} finally
  playwright.close()
```

Or if you wanted to capture screenshots after _every_ action, you could install test callbacks:

```scala
val playwright = Playwright.create()
try {
  val page = newChrome(playwright, "https://test-url.com")

  // [!code highlight:10]
  // Create a callback that will run after each action completes
  val takeScreenshotAfterEachAction = {
    var counter = 0
    dsl.callbacks.aroundActions.after { (_, name, _) =>
      counter += 1
      val path = Paths.get(s"screenshot-$counter.png")
      page.screenshot(new Page.ScreenshotOptions().setPath(path))
      println(s"Action $name completed. Screenshot: $path")
    }
  }

  Plan(test, invariant)
    .withoutState
    .withObserver(observer)
    .withRef(page)
    .withRetryPolicy(Retry.Policy.fixedIntervalWithTimeout(20 millis, 10 seconds))
    .withCallbacks(takeScreenshotAfterEachAction) // [!code highlight]
    .run()
    .assert()
} finally
  playwright.close()
```

## Traces

Similarly, you can record a [Playwright trace](https://playwright.dev/java/docs/trace-viewer-intro)
and save it only when a test fails — giving you Test State's structured report _and_ Playwright's Trace Viewer:

```scala
val playwright = Playwright.create()
try {
  val page = newChrome(playwright, "https://test-url.com")

  // [!code highlight:6]
  val tracing = page.context().tracing()
  tracing.start(new Tracing.StartOptions()
    .setScreenshots(true)
    .setSnapshots(true)
    .setSources(true)
  )

  val report = Plan(test, invariant)
    .withoutState
    .withObserver(observer)
    .withRef(page)
    .withRetryPolicy(Retry.Policy.fixedIntervalWithTimeout(20 millis, 10 seconds))
    .run()

  // [!code highlight:8]
  // Save the trace on failure
  if (report.failed) {
    val path = Paths.get("trace.zip")
    tracing.stop(new Tracing.StopOptions().setPath(path))
    System.err.println(s"Trace saved to: $path")
  } else {
    tracing.stop()
  }

  report.assert()
} finally
  playwright.close()
```

You can then inspect `trace.zip` by dropping it into [trace.playwright.dev](https://trace.playwright.dev/)
(which runs locally in your browser) or opening it via Playwright's CLI.

## Comparisons

Before comparing them directly, it's worth clarifying a layer distinction:
[Selenium](https://www.selenium.dev/), [Playwright](https://playwright.dev/), and [Cypress](https://www.cypress.io/)
are browser automation tools / test runners, whereas Scala Test State sits one level above the driver
(which is why it already works with both Selenium and Playwright and could work with others too).

### What Playwright and Cypress get right

Playwright and Cypress are significant upgrades to raw Selenium.

- Auto-waiting & retries: Both automatically wait for elements to appear, become actionable, and satisfy assertions
  (eg. `assertThat(locator).isVisible()`), eliminating most of the manual `Thread.sleep` / `WebDriverWait` pain of raw
  Selenium.

- Speed & modern protocols:
  - Playwright talks directly to browsers over WebSockets/CDP (CDP = Chrome DevTools Protocol).
    It uses custom builds of Firefox and WebKit to enable similar WebSocket debugging protocols in those browsers.
  - Cypress runs inside the browser loop (in an iframe)
    so it's fast as there aren't a lot of resources spent shuttling data and commands back and forth between the test
    runner and the browser.

- Debugging:
  - Playwright comes with Trace Viewer, which is a GUI tool that lets you explore recorded Playwright traces of your
    tests, meaning you can go back and forward through each action of your test and visually see what was happening
    during each action.
  - Cypress has a time-travel debugger which seems to be a GUI that lets you interactively walk through tests.

### Where Test State is fundamentally different

Even with auto-waiting and nice traces, tests written directly in Selenium, Playwright, or Cypress still share the same
imperative, micro-observation paradigm: you interleave ad-hoc DOM queries, actions, and assertions line by line inside
procedural scripts.

Test State takes a different architectural approach, which gives you things none of those three offer out of the box:

1. **Automatic invariants at every step.**
   None of Selenium, Playwright, or Cypress support invariants that are checked automatically before and after
   every action.
   Want to guarantee that no error toast ever appears, that the header badge count always matches the list length,
   or that the UI always stays in sync with your backend database?
   In Selenium / Playwright / Cypress you have to sprinkle assertions manually;
   in Test State you declare your invariants just once.

1. **Atomic snapshot consistency instead of sequential, time-skewed waits.**
   In Playwright and Cypress, assertions are evaluated and retried sequentially.
   The runner waits until assertion A passes at t₁, moves on and waits until assertion B passes at t₂,
   and then checks assertion C at t₃.
   That means a test can pass even if assertion A stopped being true by the time assertion B succeeded —
   for example, a stale `"Saved"` badge or a transiently hidden error banner passing at t₁ right before
   an async re-render breaks it at t₂.
   Every check passed _eventually_, yet the page was never actually in a coherent state where all expectations held at
   the same time.

   In Test State, all assertions for a step are evaluated against the exact same immutable `Obs` snapshot.
   If any single check fails, Test State takes a fresh snapshot and re-evaluates _all_ of them together,
   retrying until one coherent snapshot satisfies every expectation simultaneously.
   This yields a much stronger guarantee:
   the entire observed page was genuinely in sync with the expectations at a single point in time.

1. **Whole-state observations instead of interleaved micro-queries.**
   In Selenium / Playwright / Cypress, even with the Page Object Model, assertions are still scattered calls against
   live locators.
   With Test State, you define a single typed `Obs` snapshot (and `DomZipper` handles the DOM inspection in one place).
   Because observations are values, you get DRY DOM parsing, scoped HTML error excerpts on failure, and clean separation
   between _what_ you're testing and _how_ the page is structured.

1. **Stateful/property testing.**
   Selenium, Playwright, and Cypress are all designed for fixed, deterministic scripts.
   Test State lets you branch dynamically based on what's currently observed,
   and run randomised property tests or state-machine loops —
   all reusing the same actions, observations, and invariants.

1. **Around-action support.**
   Test State has two around-action capabilities: assertions and callbacks.

   **Assertions:** You can express relative "around" assertions
   (eg. `userCount.assert.increaseBy(1)`, `balance.assert.noChange`)
   and have the library take care of gathering data before and after actions (including managing retries).

   **Callbacks:** You can supply callbacks to run around each action,
   for example, taking screenshots or logging action durations.
   In fact you can call `.withLogging` on your test plan to have all observations and actions logged in colour,
   with additional info and durations, and all this functionality is implemented in user-land without special
   privileges.

1. **Structured, multi-failure reports instead of fail-fast scripts.**
   Selenium, Playwright, and Cypress all centre around stack traces and flat test output.
   Test State models tests as hierarchical trees of groups, actions, pre/post-conditions, and invariants,
   allowing for a rich report that users can use to trace through the entire test.

### Summary

| Aspect                                 | Selenium                                | Cypress                     | Playwright                  | Test State                                                                   |
| :------------------------------------- | :-------------------------------------- | :-------------------------- | :-------------------------- | :--------------------------------------------------------------------------- |
| **Primary layer**                      | Browser driver                          | Browser runner              | Browser driver + runner     | FP test paradigm on top of any driver                                        |
| **Auto-wait / retries**                | 🚫 Manual                               | ✅ Built-in (per assertion) | ✅ Built-in (per assertion) | ✅ Built-in (whole step / configurable)                                      |
| **Assertion consistency**              | 🚫 Sequential                           | 🚫 Sequential               | 🚫 Sequential               | ✅ Atomic (all checks must pass on the same snapshot)                        |
| **DOM read speed**                     | 🚫 Slow (chatty WebDriver)              | ✅ Fast (in-browser)        | ✅ Fast (CDP/WS)            | ✅ Fast                                                                      |
| **Debugging tools**                    | 🚫 DIY screenshots                      | ✅ Time-travel UI           | ✅ Trace Viewer / video     | ✅ Hierarchical reports + scoped DOM excerpts + whatever the driver supports |
| **First-class invariants**             | 🚫 No                                   | 🚫 No                       | 🚫 No                       | ✅ Yes                                                                       |
| **Relative ("around") assertions**     | 🚫 Manual                               | 🚫 Manual                   | 🚫 Manual                   | ✅ Built-in                                                                  |
| **Around-action hooks**                | 🚫 No                                   | 🚫 No                       | 🚫 No                       | ✅ Yes                                                                       |
| **State-machine / property tests**     | 🚫 DIY                                  | 🚫 DIY                      | 🚫 DIY                      | ✅ Built-in                                                                  |
| **Combine UI + DB + API in one model** | 🚫 DIY                                  | 🚫 Awkward (`cy.task`)      | 🚫 DIY                      | ✅ Native (`Ref` + `Obs`)                                                    |
| **Share browser across threads**       | ✅ Yes (with locking)                   | 🚫 No (single-threaded)     | 🚫 Impractical              | ✅ Yes (includes util for Selenium)                                          |
| **Language**                           | Java / Python / C# / Ruby / JS / Kotlin | JS                          | JS / Python / Java / .NET   | Scala / Scala.js                                                             |

### Conclusions

- If you can't use Scala or your E2E tests are short, Playwright is quite good.
- If you're happy to write your tests in Scala (your webapp itself can be in any language!),
  then especially for large or deeply stateful integration suites,
  [Test State](https://github.com/japgolly/test-state), with the power of
  <span style="text-wrap:nowrap">💪functional</span> <span style="text-wrap:nowrap">🚀programming</span>,
  is gonna solve a whole class of problems that browser runners alone don't address.

And that brings us to the end.
I hope you've enjoyed reading this!
Happy coding and happy webapp testing!
