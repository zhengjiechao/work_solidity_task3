// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import {AggregatorV3Interface} from "@chainlink/contracts/src/v0.8/shared/interfaces/AggregatorV3Interface.sol";
import "@openzeppelin/contracts-upgradeable/proxy/utils/Initializable.sol";
import "@openzeppelin/contracts-upgradeable/proxy/utils/UUPSUpgradeable.sol";
import "@openzeppelin/contracts/token/ERC721/IERC721.sol";
import "@openzeppelin/contracts/token/ERC20/IERC20.sol";

contract NftAuction is Initializable, UUPSUpgradeable {
    // 拍卖的结构体
    struct Auction {
        // 卖家地址
        address seller;
        // 持续时间，单位s
        uint256 duration;
        // 起始价格
        uint256 startPrice;
        // 是否结束
        bool ended;
        // 最高出价者的地址
        address highestBidder;
        // 最高出价者
        uint256 highestBid;
        // 开始时间，单位s
        uint256 startTime;
        // nft合约的地址
        address nftAddress;
        // nft的tokenId
        uint256 tokenId;
        // 出价者使用资产的地址（注意和tokenId有歧义），如果使用ETH则为零地址,非零地址则为ERC20的地址
        address tokenAddress;
    }

    // 状态变量
    // 拍卖id-拍卖品map
    mapping(uint256 => Auction) public auctions;
    // 下一个拍卖品id
    uint256 nextAuctionId;
    // 管理员地址
    address admin;
    // 预言机喂价的实例map
    mapping(address => AggregatorV3Interface) public priceFeeds;

    // 合约升级需将constructor函数替换成initialize函数
    function initialize() public initializer {
        admin = msg.sender;
    }

    // 创建拍卖
    function createAuction(
        uint256 _duration,
        uint256 _startPrice,
        address _nftAddress,
        uint256 _tokenId
    ) public {
        // 校验是否管理员
        require(admin == msg.sender, "Only admin can operate");
        // 校验持续时间
        require(_duration > 0, "Duration can be greater than 0 second");
        // 校验起始价格
        require(_startPrice > 0, "Start price can be greater than 0 ");
        // 创建合约之前先将对应的token授权给当前合约,当前合约可以是该token的所有者，全局授权者，后续可以进行transferFrom
        IERC721(_nftAddress).approve(address(this), _tokenId);
        // 创建拍卖
        auctions[nextAuctionId] = Auction({
            seller: msg.sender,
            duration: _duration,
            startPrice: _startPrice,
            ended: false,
            highestBidder: address(0),
            highestBid: 0,
            startTime: block.timestamp,
            nftAddress: _nftAddress,
            tokenId: _tokenId,
            tokenAddress: address(0)
        });
        nextAuctionId++;
    }

    // 参与拍卖
    function placeBid(
        uint256 _auctionId,
        uint256 amount,
        address _tokenAddress
    ) public payable {
        Auction storage auction = auctions[_auctionId];
        // 校验拍卖品的拍卖时间是否结束
        require(!auction.ended, "The acution is ended");
        // 校验持续时间
        require(
            block.timestamp < auction.startTime + auction.duration,
            "The acution is ended"
        );

        uint256 payValue;
        if (_tokenAddress == address(0)) {
            // 使用ETH出价
            payValue =
                msg.value *
                uint256(getChainlinkDataFeedLatestAnswer(_tokenAddress));
        } else {
            // 使用ERC20出价
            payValue =
                amount *
                uint256(getChainlinkDataFeedLatestAnswer(_tokenAddress));
        }
        // 换算历史最高价
        uint256 highestValue = auction.highestBid *
            uint256(getChainlinkDataFeedLatestAnswer(auction.tokenAddress));
        // 换算起始价，默认起始价为ETH的数量
        uint256 startValue = auction.startPrice *
            uint256(getChainlinkDataFeedLatestAnswer(address(0)));
        // 验证价格
        require(
            payValue > highestValue && payValue >= startValue,
            "Amount must be greater than start price and highest bid"
        );

        // 使用ERC20出价时，需将对应的ERC20转向合约，需要发起者提前授权指定金额给当前合约地址
        if (_tokenAddress != address(0)) {
            IERC20(_tokenAddress).transferFrom(
                msg.sender,
                address(this),
                amount
            );
        }

        // 将上一笔出价退还,给零地址转账，找错误（function returned an unexpected amount of data）找了好久
        if (auction.highestBid != 0) {
            if (auction.tokenAddress != address(0)) {
                IERC20(auction.tokenAddress).transfer(
                    auction.highestBidder,
                    auction.highestBid
                );
            } else {
                payable(auction.highestBidder).transfer(auction.highestBid);
            }
        }

        // 设置最高出价信息
        auction.highestBidder = msg.sender;
        if (address(0) != _tokenAddress) {
            auction.highestBid = amount;
        } else {
            auction.highestBid = msg.value;
        }
        auction.tokenAddress = _tokenAddress;
    }

    // 设置预言机喂价地址,建立映射
    function setPriceFeed(address _tokenAddress, address _priceFeed) public {
        priceFeeds[_tokenAddress] = AggregatorV3Interface(_priceFeed);
    }

    // 获取指定token的价格
    function getChainlinkDataFeedLatestAnswer(
        address _tokenAddress
    ) public view returns (int256) {
        AggregatorV3Interface priceFeed = priceFeeds[_tokenAddress];
        // prettier-ignore
        (
            /* uint80 roundId */,
            int256 answer,
            /*uint256 startedAt*/,
            /*uint256 updatedAt*/,
            /*uint80 answeredInRound*/
        ) = priceFeed.latestRoundData();
        return answer;
    }

    // 结束拍卖
    function endAuction(uint256 _auctionId) external {
        Auction storage auction = auctions[_auctionId];
        // 校验拍卖
        require(
            auction.startTime + auction.duration < block.timestamp,
            "Auction can not end"
        );
        // 校验拍卖是否已经结束
        require(!auction.ended, "Auction has ended");
        // 转移nft给买家，nft的所有者为拍卖结构体定义的卖家
        IERC721(auction.nftAddress).transferFrom(
            auction.seller,
            auction.highestBidder,
            auction.tokenId
        );
        // 拍卖金额转给卖家
        if (auction.tokenAddress != address(0)) {
            // ERC20
            IERC20(auction.tokenAddress).transfer(
                auction.seller,
                auction.highestBid
            );
        } else {
            // ETH
            payable(auction.seller).transfer(auction.highestBid);
        }
        // 设置结束标识
        auction.ended = true;
    }

    receive() external payable {}

    // 合约升级额外验证逻辑
    function _authorizeUpgrade(
        address newImplementation
    ) internal virtual override {
        require(msg.sender == admin, "Only admin can upgrade");
    }

    // 使用safeTransferFrom转账时，会校验当前合约是否实现该方法，如果有data会在该方法内接收
    function onERC721Received(
        address operator,
        address from,
        uint256 tokenId,
        bytes calldata data
    ) external pure returns (bytes4) {
        return this.onERC721Received.selector;
    }
}
