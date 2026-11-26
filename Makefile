SHELL := /bin/bash

.PHONY: help install typecheck test test-contracts test-functions test-security verify build seed deploy-firestore deploy-functions deploy-hosting

help:
	@echo "Voice IoT Waiter — Firebase control platform"
	@echo "  make install           Install workspace dependencies"
	@echo "  make typecheck         Type-check shared packages and React applications"
	@echo "  make test              Run frontend unit tests"
	@echo "  make test-contracts    Run shared Firebase contract tests"
	@echo "  make test-functions    Run Cloud Functions unit tests"
	@echo "  make test-security     Run Firestore rules tests (JDK 21 required)"
	@echo "  make verify            Run all static and automated checks"
	@echo "  make build             Build Firebase Hosting bundle"
	@echo "  make seed              Safe Admin SDK bootstrap"
	@echo "  make deploy-firestore  Deploy Firestore rules and indexes"
	@echo "  make deploy-functions  Deploy Cloud Functions"
	@echo "  make deploy-hosting    Deploy frontend hosting"

install:
	npm run install:all

typecheck:
	npm run typecheck

test:
	npm run test:frontend

test-contracts:
	npm run test:contracts

test-functions:
	npm run test:functions

test-security:
	npm run test:security

verify: typecheck test-contracts test test-functions test-security build

build:
	npm run build:hosting

seed:
	npm run seed:firestore

deploy-firestore:
	npm run deploy:firestore

deploy-functions:
	npm run deploy:functions

deploy-hosting:
	npm run deploy:hosting
