import type { Editor, FunctionStatement, BrsFile, BscFile, Identifier, CallExpression, Expression, ReturnStatement, Statement, AssignmentStatement, Program } from 'brighterscript';
import { isBrsFile, Parser, WalkMode, createVisitor, util as bscUtil, isExpressionStatement, TokenKind } from 'brighterscript';

import { BrsTranspileState } from 'brighterscript/dist/parser/BrsTranspileState';
import { SourceNode } from 'source-map';

export class FileTranspiler {
	public preprocess(program: Program, file: BscFile, editor: Editor, annotatedFunctions: Map<string, FunctionStatement>) {
		if (isBrsFile(file)) {
			this.walkBscExpressions(program, file, editor, annotatedFunctions);
		}
	}
	private walkBscExpressions(program: Program, file: BrsFile, editor: Editor, annotatedFunctions: Map<string, FunctionStatement>) {
		const { brs } = program.factory.ast;
		file.ast.walk(createVisitor({
			CallExpression: (call) => {
				const parts = bscUtil.getAllDottedGetParts(call.callee);
				return (
					this.inlineCall(brs, file, editor, call, parts ?? [], annotatedFunctions)
				);
			}
		}), {
			walkMode: WalkMode.visitAllRecursive,
			editor: editor
		});
	}

	private inlineCall(brs: Program['factory']['ast']['brs'], file: BrsFile, editor: Editor, call: CallExpression, parts: Identifier[], annotatedFunctions: Map<string, FunctionStatement>) {
		const fullFunctionName = parts?.map(x => x.text).join('.').toLowerCase();
		const annotatedFunction = annotatedFunctions.get(fullFunctionName);
		if (annotatedFunction) {
			const parameterMap = new Map<string, Expression>();

			for (let index = 0; index < annotatedFunction.func.parameters.length; index++) {
				const annotatedParameter = annotatedFunction.func.parameters[index];
				const callArgument = call.args[index] ?? annotatedParameter?.defaultValue;
				parameterMap.set(annotatedParameter.tokens.name.text, callArgument);
			}

			const clonedStatement = this.cloneStatement<ReturnStatement>(annotatedFunction.func.body.statements[0]);
			clonedStatement.walk(createVisitor({
				VariableExpression: (variable) => {
					const arg = parameterMap.get(variable.tokens.name.text);
					if (arg) {
						return this.cloneExpression(arg, file);
					}
				}
			}), {
				walkMode: WalkMode.visitAllRecursive,
				editor: editor
			});

			if (isExpressionStatement(call.parent)) {
				return clonedStatement.value;
			} else {
				return brs.createGroupingExpression({
					leftParen: brs.createToken(TokenKind.LeftParen),
					rightParen: brs.createToken(TokenKind.RightParen),
					expression: clonedStatement.value!
				});
			}
		}
	}

	private cloneStatement<T>(statement: Statement) {
		return statement.clone() as T;
	}

	private cloneExpression<T = Expression>(expression: Expression, file: BrsFile) {
		const newCode = new SourceNode(null, null, null, [
			(expression.transpile(new BrsTranspileState(file)) as any)
		]).toString();
		return (Parser.parse(`__thing = ${newCode}`).ast.statements[0] as AssignmentStatement).value as T;
	}
}

