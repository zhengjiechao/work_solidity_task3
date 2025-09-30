const { ethers, upgrades } = require("hardhat")
const fs = require("fs")
const path = require("path")

// 合约升级
module.exports = async function ({ getNamedAccounts, deployments }) {
    const { save } = deployments
    const { deployer } = await getNamedAccounts()
    console.log("config文件中的部署用户地址---", deployer)

    // 读取当前文件夹中.cache/proxyNftAuction.json文件
    const storePath = path.resolve(__dirname, "./.cache/proxyNftAuction.json")
    const storeData = fs.readFileSync(storePath, "utf-8")
    const { proxyAddress, implAddress, abi } = JSON.parse(storeData)

    // 获取合约工厂中的NftAuction合约的V2版本
    const NftAuctionV2 = await ethers.getContractFactory("NftAuctionV2")
    
    // 升级代理合约
    const nftAuctionProxyV2 = await upgrades.upgradeProxy(proxyAddress, NftAuctionV2)
    await nftAuctionProxyV2.waitForDeployment()
    const proxyAddressV2 = await nftAuctionProxyV2.getAddress()
    console.log("升级后的代理地址---", proxyAddressV2)

    // 将合约的部署信息写到deployments/NftAuctionProxyV2.json文件中，供deployments.get()方法读取
    await save("NftAuctionProxyV2", {
        abi: NftAuctionV2.interface.format("json"),
        address: proxyAddressV2,
    })
}

// 打个标签供外部使用
module.exports.tags = ["upgradeNftAuction"]