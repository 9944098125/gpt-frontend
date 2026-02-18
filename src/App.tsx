// src/App.tsx

import React, { useState, useRef, useEffect } from "react";
import ReactMarkdown from "react-markdown";
import type { Components } from "react-markdown";
import remarkGfm from "remark-gfm";
import { Prism as SyntaxHighlighter } from "react-syntax-highlighter";
import { oneDark } from "react-syntax-highlighter/dist/esm/styles/prism";
import "./App.css";

type AnswerType = "code" | "theory";

const App: React.FC = () => {
	const [prompt, setPrompt] = useState<string>("");
	const [answer, setAnswer] = useState<string>("");
	const [loading, setLoading] = useState<boolean>(false);

	const bottomRef = useRef<HTMLDivElement>(null);
	const defaultType: AnswerType = "theory";

	useEffect(() => {
		bottomRef.current?.scrollIntoView({ behavior: "smooth" });
	}, [answer]);

	const submitPrompt = async (): Promise<void> => {
		if (!prompt.trim()) return;

		setAnswer("");
		setLoading(true);

		try {
			const response = await fetch(
				"https://gpt-backend-production-3ae4.up.railway.app/api/generate-stream",
				{
					method: "POST",
					headers: { "Content-Type": "application/json" },
					body: JSON.stringify({ prompt: prompt.trim(), type: defaultType }),
				},
			);

			if (!response.body) throw new Error("No response body");

			const reader = response.body.getReader();
			const decoder = new TextDecoder();

			let accumulatedText = "";
			// Buffer for incomplete lines (SSE can split across TCP chunks)
			let lineBuffer = "";
			// Collect data line payloads for current event (SSE joins with \n)
			let eventDataLines: string[] = [];

			while (true) {
				const { done, value } = await reader.read();
				if (done) break;

				lineBuffer += decoder.decode(value, { stream: true });
				const lines = lineBuffer.split("\n");
				// Keep last part in buffer if it doesn't end with \n (incomplete line)
				lineBuffer = lines.pop() ?? "";

				for (const line of lines) {
					if (line.startsWith("event: end")) {
						setLoading(false);
						break;
					}
					if (line.startsWith("data: ")) {
						const payload = line.slice(6);
						if (payload.startsWith("{")) continue; // skip JSON meta
						eventDataLines.push(payload);
					} else if (line.trim() === "") {
						// Blank line = end of event; join data lines with \n (SSE spec)
						if (eventDataLines.length > 0) {
							accumulatedText += eventDataLines.join("\n");
							eventDataLines = [];
							setAnswer(accumulatedText);
						}
					}
				}
			}

			// Flush any remaining event data
			if (eventDataLines.length > 0) {
				accumulatedText += eventDataLines.join("\n");
				setAnswer(accumulatedText);
			}

			setLoading(false);
		} catch (error) {
			setAnswer("❌ Error generating response.");
		} finally {
			setLoading(false);
		}
	};

	const markdownComponents: Components = {
		code({ className, children }) {
			const match = /language-(\w+)/.exec(className || "");

			if (match) {
				return (
					<div className="code-wrapper">
						<SyntaxHighlighter
							language={match[1]}
							style={oneDark as any}
							PreTag="div"
							customStyle={{ fontSize: "15px" }}>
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

			<textarea
				placeholder="Ask your question..."
				value={prompt}
				onChange={(e) => setPrompt(e.target.value)}
				onKeyDown={(e) => {
					if (e.key === "Enter" && !e.shiftKey) {
						e.preventDefault();
						submitPrompt();
					}
				}}
			/>

			<div className="controls">
				<button onClick={submitPrompt} disabled={loading}>
					{loading ? "Generating..." : "Generate"}
				</button>
			</div>

			{loading && <div className="loader" />}

			<div className="answer-box">
				<ReactMarkdown
					remarkPlugins={[remarkGfm]}
					components={markdownComponents}>
					{answer}
				</ReactMarkdown>
				<div ref={bottomRef} />
			</div>
		</div>
	);
};

export default App;
