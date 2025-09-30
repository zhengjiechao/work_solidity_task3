const { deployments, upgrades } = require("hardhat")
const fs = require("fs")
const path = require("path")

// 代理部署
module.exports = async ({ getNamedAccounts, deployments }) => {
    const { save } = deployments;
    const { deployer } = await getNamedAccounts();
    console.log("config文件中的部署用户地址---", deployer);

    // 获取合约工厂中的NftAuction合约
    const NftAuction = await ethers.getContractFactory("NftAuction");

    // 通过代理部署合约
    const nftAuctionProxy = await upgrades.deployProxy(NftAuction, [], {
        kind: "uups",
        initializer: "initialize",
    })

    // 等待合约部署完成
    await nftAuctionProxy.waitForDeployment();

    // 代理合约地址和实现合约地址
    const proxyAddress = await nftAuctionProxy.getAddress();
    console.log("代理合约地址---", proxyAddress);
    const implAddress = await upgrades.erc1967.getImplementationAddress(proxyAddress);
    console.log("实现合约地址---", implAddress);

    // 将合约的部署信息保存在本地文件中
    const storePath = path.resolve(__dirname, "./.cache/proxyNftAuction.json")
    fs.writeFileSync(
        storePath,
        JSON.stringify({
            proxyAddress,
            implAddress,
            abi: NftAuction.interface.format("json"),
        })
    )

    // 将合约的部署信息写到deployments/NftAuctionProxy.json文件中，供deployments.get()方法读取
    await save("NftAuctionProxy", {
        abi: NftAuction.interface.format("json"),
        address: proxyAddress,
        // args: [],
        // log: true
    })
};

// 打个标签供外部使用
module.exports.tags = ["deployNftAuction"];
