import {
  aws_apigatewayv2 as apigateway,
  aws_apigatewayv2_integrations as apigatewayIntegrations,
  aws_dynamodb as dynamodb,
  aws_lambda as lambda,
  aws_route53 as route53,
  aws_logs as logs,
  aws_certificatemanager as acm,
  aws_s3 as s3,
  aws_ssm as ssm,
  aws_cognito as cognito,
  aws_cloudfront as cloudfront,
  aws_route53_targets as route53Targets,
} from "aws-cdk-lib";

import * as s3deploy from "aws-cdk-lib/aws-s3-deployment";
import * as cdk from "aws-cdk-lib/core";
import { Construct } from "constructs";
import { PARAMETER_BASE_PATH } from "../constants";

interface ApiStackProps extends cdk.StackProps {
  projectBucket: s3.Bucket;
  userPool: cognito.UserPool;
  dynamodbTable: dynamodb.TableV2;
  cloudfrontDistribution: cloudfront.Distribution;
  hostedZone: route53.HostedZone;
  certificateArn: string;
}

export class ApiStack extends cdk.Stack {
  public readonly apiFunction: lambda.Function;
  constructor(scope: Construct, id: string, props: ApiStackProps) {
    super(scope, id, props);

    const logGroup = new logs.LogGroup(this, "ApiLogGroup", {
      logGroupName: `/aws/lambda/itala/api`,
      retention: logs.RetentionDays.ONE_WEEK,
      removalPolicy: cdk.RemovalPolicy.DESTROY,
    });

    const apiArtifact = new s3deploy.BucketDeployment(this, "ApiArtifact", {
      sources: [s3deploy.Source.asset("./assets/api")],
      destinationBucket: props.projectBucket,
      destinationKeyPrefix: "api/latest",
    });

    this.apiFunction = new lambda.Function(this, "ApiFunction", {
      functionName: "ItalaApiFunction",
      runtime: lambda.Runtime.PROVIDED_AL2023,
      architecture: lambda.Architecture.ARM_64,
      handler: "main",
      code: lambda.Code.fromBucketV2(
        props.projectBucket,
        "api/latest/function.zip",
      ),
      loggingFormat: lambda.LoggingFormat.JSON,
      applicationLogLevelV2: lambda.ApplicationLogLevel.INFO,
      systemLogLevelV2: lambda.SystemLogLevel.INFO,
      logGroup: logGroup,
      environment: {
        COGNITO_USER_POOL_ID: props.userPool.userPoolId,
        DYNAMODB_TABLE_NAME: props.dynamodbTable.tableName,
      },
    });

    new ssm.StringParameter(this, "ApiFunctionNameParameter", {
      parameterName: `/${PARAMETER_BASE_PATH}/api-function-name`,
      stringValue: this.apiFunction.functionName,
    });

    new ssm.StringParameter(this, "ApiFunctionsS3UriParameter", {
      parameterName: `/${PARAMETER_BASE_PATH}/api-function-s3-uri`,
      stringValue: `s3://${props.projectBucket.bucketName}/api/latest/function.zip`,
    });

    new ssm.StringParameter(this, "ApiFunctionS3UriBaseParameter", {
      parameterName: `/${PARAMETER_BASE_PATH}/api-function-s3-uri-base`,
      stringValue: `s3://${props.projectBucket.bucketName}/api`,
    });

    this.apiFunction.node.addDependency(apiArtifact);
    props.projectBucket.grantRead(this.apiFunction, "api/latest/function.zip");
    props.dynamodbTable.grantReadWriteData(this.apiFunction);

    const apexDomain = props.hostedZone.zoneName.split(".").slice(1).join(".");
    const apiGateway = new apigateway.HttpApi(this, "ApiGateway", {
      apiName: "itala",
      createDefaultStage: true,
      corsPreflight: {
        allowOrigins: [
          `https://${props.cloudfrontDistribution.distributionDomainName}`,
          `https://app.${props.hostedZone.zoneName}`,
          `https://app.${apexDomain}`,
        ],
        allowMethods: [apigateway.CorsHttpMethod.ANY],
        allowHeaders: [
          "Accept",
          "Authorization",
          "Content-Type",
          "Idempotency-Key",
        ],
      },
    });

    apiGateway.addRoutes({
      path: "/{proxy+}",
      methods: [apigateway.HttpMethod.ANY],
      integration: new apigatewayIntegrations.HttpLambdaIntegration(
        "ApiIntegration",
        this.apiFunction,
      ),
    });

    const certificate = acm.Certificate.fromCertificateArn(
      this,
      "Certificate",
      props.certificateArn,
    );

    const apiDomainName = new apigateway.DomainName(this, "ApiDomainName", {
      domainName: `api.${props.hostedZone.zoneName}`,
      certificate,
    });

    new apigateway.ApiMapping(this, "ApiMapping", {
      api: apiGateway,
      domainName: apiDomainName,
    });

    new route53.ARecord(this, "ApiDomainRecord", {
      zone: props.hostedZone,
      recordName: "api",
      target: route53.RecordTarget.fromAlias(
        new route53Targets.ApiGatewayv2DomainProperties(
          apiDomainName.regionalDomainName,
          apiDomainName.regionalHostedZoneId,
        ),
      ),
    });

    new ssm.StringParameter(this, "ApiBaseUrlParameter", {
      parameterName: `/${PARAMETER_BASE_PATH}/api-base-url`,
      stringValue: `https://${apiDomainName.name}`,
    });
  }
}
