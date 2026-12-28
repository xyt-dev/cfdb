import hashlib
from importlib import import_module
import json
from pathlib import Path
import unittest

from editorial_model import canonical_json


statement_parser = import_module("statement_parser")
ParseError = statement_parser.ParseError
parse_statement_html = statement_parser.parse_statement_html
render_statement_html = import_module("statement_render").render_statement_html

FIXTURES = Path(__file__).parent / "fixtures" / "statements"


def _fixture(name: str) -> str:
    return (FIXTURES / name).read_text(encoding="utf-8")


def _walk(node):
    yield node
    for child in node.children:
        yield from _walk(child)


def _roles(root) -> list[str]:
    return [str(node.attrs["role"]) for node in _walk(root) if "role" in node.attrs]


def _nodes_with_role(root, role: str):
    return [node for node in _walk(root) if node.attrs.get("role") == role]


def _plain_text(node) -> str:
    return (node.text or "") + "".join(_plain_text(child) for child in node.children)


class StatementParserTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.expected = json.loads(_fixture("expected.json"))

    def parse_fixture(
        self,
        name: str,
        *,
        problem_code: str,
        contest_id: str,
        index: str,
    ):
        return parse_statement_html(
            _fixture(name),
            problem_code=problem_code,
            contest_id=contest_id,
            index=index,
            source_url=f"https://codeforces.com/contest/{contest_id}/problem/{index}",
        )

    def test_fixture_checksums(self):
        manifest = json.loads(_fixture("manifest.json"))
        recorded = {entry["path"] for entry in manifest["fixtures"]}
        actual = {
            path.name
            for path in FIXTURES.iterdir()
            if path.is_file() and path.name != "manifest.json"
        }

        self.assertEqual(recorded, actual)
        for entry in manifest["fixtures"]:
            payload = (FIXTURES / entry["path"]).read_bytes()
            self.assertEqual(entry["encoding"], "utf-8")
            self.assertEqual(entry["newline"], "lf")
            self.assertNotIn(b"\r\n", payload)
            payload.decode("utf-8")
            self.assertEqual(hashlib.sha256(payload).hexdigest(), entry["sha256"])

    def test_preserves_metadata_sections_and_sample_pairs(self):
        document = self.parse_fixture(
            "normal.html",
            problem_code="1700A",
            contest_id="1700",
            index="A",
        )
        expected = self.expected["normal"]

        self.assertEqual(document.problem_code, expected["problemCode"])
        self.assertEqual(_roles(document.root), expected["roles"])
        samples = _nodes_with_role(document.root, "sample")
        self.assertEqual(len(samples), 2)
        for sample in samples:
            self.assertEqual(
                [child.attrs["role"] for child in sample.children],
                ["sample_input", "sample_output"],
            )
        self.assertEqual(
            [_plain_text(node) for node in _nodes_with_role(document.root, "sample_input")],
            expected["sampleInputText"],
        )
        self.assertEqual(
            [_plain_text(node) for node in _nodes_with_role(document.root, "sample_output")],
            expected["sampleOutputText"],
        )

    def test_one_sample_test_wrapper_can_contain_multiple_pairs(self):
        document = parse_statement_html(
            """
            <div class="problem-statement">
              <div class="header"><div class="title">A. Grouped Samples</div></div>
              <div class="problem-description"><p>Body</p></div>
              <div class="sample-tests">
                <div class="section-title">Examples</div>
                <div class="sample-test">
                  <div class="input"><div class="title">Input</div><pre>1</pre></div>
                  <div class="output"><div class="title">Output</div><pre>one</pre></div>
                  <div class="input"><div class="title">Input</div><pre>2</pre></div>
                  <div class="output"><div class="title">Output</div><pre>two</pre></div>
                  <div class="input"><div class="title">Input</div><pre>3</pre></div>
                  <div class="output"><div class="title">Output</div><pre>three</pre></div>
                </div>
              </div>
            </div>
            """,
            problem_code="1000A",
            contest_id="1000",
            index="A",
            source_url="https://codeforces.com/contest/1000/problem/A",
        )

        samples = _nodes_with_role(document.root, "sample")
        self.assertEqual(len(samples), 3)
        self.assertEqual(
            [_plain_text(node) for node in _nodes_with_role(document.root, "sample_input")],
            ["Input1", "Input2", "Input3"],
        )
        self.assertEqual(
            [_plain_text(node) for node in _nodes_with_role(document.root, "sample_output")],
            ["Outputone", "Outputtwo", "Outputthree"],
        )


    def test_empty_grouped_sample_wrapper_represents_no_samples(self):
        document = parse_statement_html(
            """
            <div class="problem-statement">
              <div class="header"><div class="title">D. No Samples</div></div>
              <div class="sample-tests">
                <div class="section-title">Examples</div>
                <div class="sample-test"></div>
              </div>
              <div class="note"><p>This problem has no samples.</p></div>
            </div>
            """,
            problem_code="171D",
            contest_id="171",
            index="D",
            source_url="https://codeforces.com/contest/171/problem/D",
        )

        self.assertEqual(len(_nodes_with_role(document.root, "samples")), 1)
        self.assertEqual(_nodes_with_role(document.root, "sample"), [])
        self.assertIn("This problem has no samples.", _plain_text(document.root))

    def test_grouped_sample_wrapper_ignores_legacy_br_separators(self):
        document = parse_statement_html(
            """
            <div class="problem-statement">
              <div class="header"><div class="title">I. Legacy Samples</div></div>
              <div class="sample-tests">
                <div class="section-title">Examples</div>
                <div class="sample-test">
                  <div class="input"><div class="title">Input</div><pre>1</pre></div>
                  <div class="output"><div class="title">Output</div><pre>one</pre></div>
                  <br><br>
                  <div class="input"><div class="title">Input</div><pre>2</pre></div>
                  <div class="output"><div class="title">Output</div><pre>two</pre></div>
                  <br>
                </div>
              </div>
            </div>
            """,
            problem_code="45I",
            contest_id="45",
            index="I",
            source_url="https://codeforces.com/contest/45/problem/I",
        )

        self.assertEqual(len(_nodes_with_role(document.root, "sample")), 2)
        self.assertEqual(
            [_plain_text(node) for node in _nodes_with_role(document.root, "sample_input")],
            ["Input1", "Input2"],
        )
        self.assertEqual(
            [_plain_text(node) for node in _nodes_with_role(document.root, "sample_output")],
            ["Outputone", "Outputtwo"],
        )

    def test_grouped_sample_wrapper_rejects_malformed_sequences(self):
        input_node = '<div class="input"><div class="title">Input</div><pre>1</pre></div>'
        output_node = '<div class="output"><div class="title">Output</div><pre>one</pre></div>'
        cases = {
            "output-first": output_node + input_node,
            "duplicate-input": input_node + input_node + output_node,
            "trailing-input": input_node,
            "intervening-node": input_node + "<p>unexpected</p>" + output_node,
            "intervening-interaction-log": input_node
            + '<div class="interaction-log"><div class="title">Interaction log</div><pre>&lt; 1</pre></div>'
            + output_node,
        }

        for name, children in cases.items():
            with self.subTest(name=name):
                with self.assertRaisesRegex(ParseError, "^invalid-sample-pair$"):
                    parse_statement_html(
                        f"""
                        <div class="problem-statement">
                          <div class="header"><div class="title">A. Malformed Samples</div></div>
                          <div class="sample-tests">
                            <div class="sample-test">{children}</div>
                          </div>
                        </div>
                        """,
                        problem_code="1000A",
                        contest_id="1000",
                        index="A",
                        source_url="https://codeforces.com/contest/1000/problem/A",
                    )


    def test_unwrapped_sample_pair_rejects_intervening_nodes(self):
        with self.assertRaisesRegex(ParseError, "^invalid-sample-pair$"):
            parse_statement_html(
                """
                <div class="problem-statement">
                  <div class="header"><div class="title">A. Malformed Legacy Samples</div></div>
                  <div class="sample-tests">
                    <div class="input"><div class="title">Input</div><pre>1</pre></div>
                    <p>unexpected</p>
                    <div class="output"><div class="title">Output</div><pre>one</pre></div>
                  </div>
                </div>
                """,
                problem_code="1000A",
                contest_id="1000",
                index="A",
                source_url="https://codeforces.com/contest/1000/problem/A",
            )

    def test_interaction_log_samples_parse_wrapped_compact_and_unwrapped(self):
        document = parse_statement_html(
            """
            <div class="problem-statement">
              <div class="header"><div class="title">B. Secret String Patterns</div></div>
              <div class="problem-description"><p>Interactive task.</p></div>
              <div class="sample-tests">
                <div class="section-title">Example</div>
                <div class="sample-test">
                  <div class="interaction-log interactionLog">
                    <div class="title">Interaction log</div>
                    <pre data-content="&lt; 2&#10;&gt; ? 1 1">
<span class="interaction-log-line IN"><span class="direction" title="input">&lt; </span>2</span>
<span class="interaction-log-line OUT"><span class="direction" title="output">&gt; </span>? 1 1</span></pre>
                  </div>
                  <div class="interaction-log interactionLog">
                    <div class="title">Лог взаимодействия</div>
                    <pre><span class="interaction-log-line IN"><span class="direction">&lt; </span>5</span><span class="interaction-log-line OUT"><span class="direction">&gt; </span>! YES</span></pre>
                  </div>
                </div>
                <div class="interaction-log">
                  <div class="title">Direct Log</div>
                  <pre>&lt; 1
&gt; ! 1</pre>
                </div>
              </div>
            </div>
            """,
            problem_code="2280B",
            contest_id="2280",
            index="B",
            source_url="https://codeforces.com/contest/2280/problem/B",
        )

        samples = _nodes_with_role(document.root, "sample")
        self.assertEqual(len(samples), 3)
        for sample in samples:
            self.assertEqual(
                [child.attrs["role"] for child in sample.children],
                ["sample_interaction"],
            )
        parts = _nodes_with_role(document.root, "sample_interaction")
        self.assertEqual([part.children[0].attrs for part in parts], [{"level": 3}] * 3)
        self.assertEqual(
            [_plain_text(part.children[0]) for part in parts],
            ["Interaction log", "Лог взаимодействия", "Direct Log"],
        )
        code_blocks = [
            child.text
            for part in parts
            for child in part.children
            if child.kind == "code_block"
        ]
        self.assertEqual(
            code_blocks,
            [
                "< 2\n> ? 1 1",
                "< 5\n> ! YES",
                "< 1\n> ! 1",
            ],
        )
        html = render_statement_html(document)
        self.assertEqual(html.count('class="cf-sample"'), 3)
        self.assertEqual(html.count('class="cf-sample-interaction"'), 3)
        self.assertIn(
            '<section class="cf-sample-interaction"><h3>Interaction log</h3>'
            "<pre><code>&lt; 2\n&gt; ? 1 1</code></pre></section>",
            html,
        )

    def test_localized_labels_do_not_determine_section_identity(self):
        document = self.parse_fixture(
            "localized.html",
            problem_code="1970A1",
            contest_id="1970",
            index="A1",
        )

        self.assertEqual(document.problem_code, self.expected["localized"]["problemCode"])
        self.assertEqual(_roles(document.root), self.expected["localized"]["roles"])
        input_section = _nodes_with_role(document.root, "input_specification")[0]
        self.assertIn("Входные данные", _plain_text(input_section))

    def test_limit_property_titles_restore_visual_colons(self):
        document = parse_statement_html(
            """
            <div class="problem-statement">
              <div class="header">
                <div class="title">A. Limits</div>
                <div class="time-limit">
                  <div class="property-title">time limit per test</div>1 second
                </div>
                <div class="memory-limit">
                  <div class="property-title">ограничение памяти：</div>256 мегабайт
                </div>
              </div>
              <div class="problem-description"><p>Body</p></div>
            </div>
            """,
            problem_code="1000A",
            contest_id="1000",
            index="A",
            source_url="https://codeforces.com/contest/1000/problem/A",
        )

        time_limit = _nodes_with_role(document.root, "time_limit")[0]
        memory_limit = _nodes_with_role(document.root, "memory_limit")[0]
        self.assertEqual(_plain_text(time_limit).rstrip(), "time limit per test:1 second")
        self.assertEqual(_plain_text(memory_limit).rstrip(), "ограничение памяти：256 мегабайт")
        html = render_statement_html(document)
        self.assertIn(
            '<div class="cf-time-limit">time limit per test:1 second',
            html,
        )
        self.assertIn(
            '<div class="cf-memory-limit">ограничение памяти：256 мегабайт',
            html,
        )


    def test_live_preformatted_lines_titles_and_hidden_standard_channels(self):
        document = parse_statement_html(
            """
            <div class="problem-statement">
              <div class="header">
                <div class="title">A. Live Shapes</div>
                <div class="input-file input-standard"><div class="property-title">input</div>standard input</div>
                <div class="output-file output-standard"><div class="property-title">output</div>standard output</div>
              </div>
              <div class="problem-description">
                <pre>namespace Solution {<br>    operation Solve () : ()<br><br>}</pre>
              </div>
              <div class="sample-tests">
                <div class="section-title">Example</div>
                <div class="sample-test">
                  <div class="input">
                    <div class="title">Input</div>
                    <pre><div class="test-example-line">7</div><div class="test-example-line">1 1</div><div class="test-example-line">2 3</div></pre>
                  </div>
                  <div class="output">
                    <div class="title">Output</div>
                    <pre>1<br>12<br>13</pre>
                  </div>
                </div>
              </div>
            </div>
            """,
            problem_code="1700A",
            contest_id="1700",
            index="A",
            source_url="https://codeforces.com/contest/1700/problem/A",
        )

        roles = _roles(document.root)
        self.assertNotIn("input_channel", roles)
        self.assertNotIn("output_channel", roles)
        code_blocks = [node for node in _walk(document.root) if node.kind == "code_block"]
        self.assertEqual(
            [node.text for node in code_blocks],
            [
                "namespace Solution {\n    operation Solve () : ()\n\n}",
                "7\n1 1\n2 3\n",
                "1\n12\n13",
            ],
        )

        sample_input = _nodes_with_role(document.root, "sample_input")[0]
        sample_output = _nodes_with_role(document.root, "sample_output")[0]
        self.assertEqual(sample_input.children[0].kind, "heading")
        self.assertEqual(sample_input.children[0].attrs, {"level": 3})
        self.assertEqual(_plain_text(sample_input), "Input7\n1 1\n2 3\n")
        self.assertEqual(sample_output.children[0].kind, "heading")
        self.assertEqual(sample_output.children[0].attrs, {"level": 3})
        self.assertEqual(_plain_text(sample_output), "Output1\n12\n13")

    def test_interaction_scoring_and_custom_sections_keep_source_order(self):
        document = self.parse_fixture(
            "interaction.html",
            problem_code="1000B",
            contest_id="1000",
            index="B",
        )

        self.assertEqual(_roles(document.root), self.expected["interaction"]["roles"])
        custom = _nodes_with_role(document.root, "custom")[0]
        self.assertEqual(custom.attrs["title"], self.expected["interaction"]["customTitle"])

    def test_unsafe_elements_urls_and_event_attributes_are_discarded(self):
        document = self.parse_fixture(
            "unsafe.html",
            problem_code="1000D",
            contest_id="1000",
            index="D",
        )
        serialized = canonical_json(document)

        self.assertNotIn("onclick", serialized)
        self.assertNotIn("onmouseover", serialized)
        self.assertNotIn("onerror", serialized)
        self.assertNotIn("javascript:", serialized)
        self.assertNotIn("SCRIPT_TEXT_MUST_NOT_SURVIVE", serialized)
        self.assertNotIn("STYLE_TEXT_MUST_NOT_SURVIVE", serialized)
        self.assertNotIn("FRAME_TEXT_MUST_NOT_SURVIVE", serialized)
        self.assertIn("unsafe link text", serialized)
        self.assertIn("https://codeforces.com/", serialized)

    def test_malformed_dom_is_recovered_without_losing_sections(self):
        document = self.parse_fixture(
            "malformed.html",
            problem_code="1000C",
            contest_id="1000",
            index="C",
        )

        self.assertEqual(
            _roles(document.root),
            ["title", "body", "input_specification", "output_specification"],
        )
        self.assertIn("First paragraph", _plain_text(document.root))
        self.assertIn("two", _plain_text(document.root))

    def test_requires_exactly_one_problem_statement_island(self):
        with self.assertRaisesRegex(ParseError, "missing-problem-statement"):
            parse_statement_html(
                "<div>none</div>",
                problem_code="1A",
                contest_id="1",
                index="A",
                source_url="https://codeforces.com/contest/1/problem/A",
            )
        with self.assertRaisesRegex(ParseError, "ambiguous-problem-statement"):
            parse_statement_html(
                '<div class="problem-statement"></div><div class="problem-statement"></div>',
                problem_code="1A",
                contest_id="1",
                index="A",
                source_url="https://codeforces.com/contest/1/problem/A",
            )

    def test_rejects_mismatched_exact_problem_identity(self):
        with self.assertRaisesRegex(ParseError, "invalid-problem-identity"):
            self.parse_fixture(
                "normal.html",
                problem_code="1700A2",
                contest_id="1700",
                index="A1",
            )


if __name__ == "__main__":
    unittest.main()
