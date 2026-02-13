import React, { useState, useRef, useEffect } from "react";
import ReactMarkdown from "react-markdown";
import type { Components } from "react-markdown";
import { Prism as SyntaxHighlighter } from "react-syntax-highlighter";
import { oneDark } from "react-syntax-highlighter/dist/esm/styles/prism";
import "./App.css";

type AnswerType = "code" | "theory";

const SpeechRecognitionAPI =
	typeof window !== "undefined" &&
	(window.SpeechRecognition || (window as any).webkitSpeechRecognition);

const App: React.FC = () => {
	const [prompt, setPrompt] = useState("");
	const [type, setType] = useState<AnswerType>("theory");
	const [answer, setAnswer] = useState("");
	const [loading, setLoading] = useState(false);
	const [isListening, setIsListening] = useState(false);

	const bottomRef = useRef<HTMLDivElement>(null);
	const recognitionRef = useRef<SpeechRecognition | null>(null);
	const transcriptRef = useRef("");

	useEffect(() => {
		bottomRef.current?.scrollIntoView({ behavior: "smooth" });
	}, [answer]);

	const formatMarkdown = (text: string): string => {
		// Fix broken "javascript//" pattern
		const fixed = text.replace(
			/javascript\/\/([\s\S]*?)(?=\n##|\n[A-Z]|\n$)/g,
			(_match, code) => {
				return `\n\`\`\`javascript\n${code.trim()}\n\`\`\`\n`;
			},
		);

		return fixed;
	};

	const submitPrompt = async (promptText: string) => {
		if (!promptText.trim()) return;

		setPrompt(promptText.trim());
		setAnswer("");
		setLoading(true);

		const response = await fetch("http://localhost:5050/api/generate-stream", {
			method: "POST",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify({ prompt: promptText.trim(), type }),
		});

		if (!response.body) {
			setLoading(false);
			return;
		}

		const reader = response.body.getReader();
		const decoder = new TextDecoder();
		let currentEvent: string | null = null;

		while (true) {
			const { done, value } = await reader.read();
			if (done) break;

			const chunk = decoder.decode(value);
			const lines = chunk.split("\n");

			for (const line of lines) {
				if (line.startsWith("event: ")) {
					currentEvent = line.replace("event: ", "").trim();
					continue;
				}
				if (line.startsWith("data: ")) {
					const text = line.replace("data: ", "");
					// Skip metadata sent with event: end (e.g. {"reasoningTokens":0})
					if (currentEvent === "end") continue;
					// Skip standalone metadata JSON that might appear without event line
					if (/^\s*\{\s*"reasoningTokens"\s*:/.test(text)) continue;
					setAnswer((prev) => formatMarkdown(prev + text));
				}
			}
		}

		setLoading(false);
	};

	const handleSubmit = () => submitPrompt(prompt);

	const toggleListening = () => {
		if (!SpeechRecognitionAPI) {
			alert("Speech recognition is not supported in this browser.");
			return;
		}

		if (isListening) {
			recognitionRef.current?.stop();
			return;
		}

		transcriptRef.current = "";
		setPrompt("");
		const Recognition = SpeechRecognitionAPI as typeof window.SpeechRecognition;
		const recognition = new Recognition();
		recognition.continuous = true;
		recognition.interimResults = true;
		recognition.lang = "en-US";

		recognition.onresult = (event: SpeechRecognitionEvent) => {
			for (let i = event.resultIndex; i < event.results.length; i++) {
				const transcript = event.results[i][0].transcript;
				if (event.results[i].isFinal) {
					transcriptRef.current += transcript;
					setPrompt(transcriptRef.current.trim());
				}
			}
		};

		recognition.onend = () => {
			setIsListening(false);
			recognitionRef.current = null;
			const finalText = transcriptRef.current.trim();
			transcriptRef.current = "";
			if (finalText) {
				setPrompt(finalText);
			}
		};

		recognition.onerror = (event: SpeechRecognitionErrorEvent) => {
			if (event.error !== "aborted") {
				setIsListening(false);
				recognitionRef.current = null;
			}
		};

		recognitionRef.current = recognition;
		recognition.start();
		setIsListening(true);
	};

	const markdownComponents: Components = {
		code({ node, className, children }) {
			const match = /language-(\w+)/.exec(className || "");

			if (match) {
				return (
					<div className="code-wrapper">
						<SyntaxHighlighter
							language={match[1]}
							style={oneDark as any}
							PreTag="div">
							{String(children).replace(/\n$/, "")}
						</SyntaxHighlighter>
					</div>
				);
			}

			return <code className="inline-code">{children}</code>;
		},
	};

	return (
		<div className="container">
			<h1>AI Assistant</h1>

			<div className="textarea-wrapper">
				<textarea
					placeholder="Ask your question..."
					value={prompt}
					onChange={(e) => setPrompt(e.target.value)}
				/>
			</div>

			<div className="controls">
				<button
					type="button"
					className="voice-btn"
					onClick={toggleListening}
					disabled={loading}
					title={isListening ? "Stop listening" : "Start voice input"}
					aria-label={isListening ? "Stop listening" : "Start voice input"}
				>
					{isListening ? (
						<svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
							<rect x="6" y="6" width="12" height="12" rx="2" />
						</svg>
					) : (
						<svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
							<path d="M12 14c1.66 0 3-1.34 3-3V5c0-1.66-1.34-3-3-3S9 3.34 9 5v6c0 1.66 1.34 3 3 3z" />
							<path d="M17 11c0 2.76-2.24 5-5 5s-5-2.24-5-5H5c0 3.53 2.61 6.43 6 6.92V21h2v-3.08c3.39-.49 6-3.39 6-6.92h-2z" />
						</svg>
					)}
				</button>
				<select
					value={type}
					onChange={(e) => setType(e.target.value as AnswerType)}>
					<option value="theory">Theory</option>
					<option value="code">Code</option>
				</select>

				<button onClick={handleSubmit} disabled={loading}>
					{loading ? "Generating..." : "Generate"}
				</button>
			</div>

			{loading && <div className="loader" />}

			<div className="answer-box">
				<ReactMarkdown components={markdownComponents}>{answer}</ReactMarkdown>
				<div ref={bottomRef} />
			</div>
		</div>
	);
};

export default App;
